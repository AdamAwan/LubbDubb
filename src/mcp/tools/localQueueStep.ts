import { z } from 'zod';
import type { LocalQueueDesk } from '../../localQueue/desk.js';
import { toolError, toolJson } from '../protocol.js';
import { toolSchema } from '../schema.js';
import type { ToolFactory } from './context.js';

// → docs/spec/37-the-local-queue.md#running-the-head

export const NOT_YOURS =
  'This tool belongs to the worker running the head of the local queue, and you are not it — or your run has ' +
  'already ended (a hard limit may have killed it).';

export function deskOf(desk: (() => LocalQueueDesk) | undefined): LocalQueueDesk | null {
  return desk?.() ?? null;
}

const stepSchema = z.object({
  step: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .describe('The step you have reached, in a few words: "Start app", "Sign in", "Drive the plan".'),
  detail: z.string().trim().max(500).optional().describe('One line on what is happening in it.'),
});

export const localQueueStep: ToolFactory = ({ deps, task }) => ({
  description:
    'Say which step of the local run you have reached. The cockpit shows each one as it happens, and a step ' +
    'counts as activity: a run that reports nothing and writes nothing for too long is killed.',
  inputSchema: toolSchema(stepSchema),
  handler: (args) => {
    const parsed = stepSchema.safeParse(args);
    if (!parsed.success) return toolError(parsed.error.issues.map((i) => i.message).join('; '));
    const desk = deskOf(deps.localQueue);
    const entry = desk?.step(task.originRef ?? '', parsed.data.step, parsed.data.detail ?? null) ?? null;
    if (entry === null) return toolError(NOT_YOURS);
    return toolJson({ recorded: parsed.data.step, steps: entry.steps.length });
  },
});
