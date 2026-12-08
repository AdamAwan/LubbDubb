import { z } from 'zod';
import { toolError, toolJson } from '../protocol.js';
import { toolSchema } from '../schema.js';
import type { ToolFactory } from './context.js';
import { deskOf, NOT_YOURS } from './localQueueStep.js';

// → docs/spec/37-the-local-queue.md#what-a-run-records

const reportSchema = z.object({
  result: z
    .enum(['passed', 'failed', 'skipped'])
    .describe('`skipped` only when nothing a user could see changed, so there was nothing to drive.'),
  summary: z.string().trim().min(1).max(500).describe('One line a person can read.'),
});

export const localQueueReport: ToolFactory = ({ deps, task }) => ({
  description:
    'End your local run with its result, once every item is recorded with evidence_record. The environment ' +
    'is handed to the next entry in the queue, so stop what you started before you call this.',
  inputSchema: toolSchema(reportSchema),
  handler: (args) => {
    const parsed = reportSchema.safeParse(args);
    if (!parsed.success) return toolError(parsed.error.issues.map((i) => i.message).join('; '));
    const desk = deskOf(deps.localQueue);
    const entry = desk?.report(task.originRef ?? '', parsed.data.result, parsed.data.summary) ?? null;
    if (entry === null) return toolError(NOT_YOURS);
    return toolJson({ status: entry.status });
  },
});
