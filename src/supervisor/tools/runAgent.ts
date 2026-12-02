import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { notBuilt, reasonField, type SupervisorToolFactory } from './context.js';

// → docs/spec/03-moves.md#free-moves

const schema = z.object({
  kind: z
    .enum(['code', 'desk'])
    .describe('`code`: a worktree on the goal’s branch (read-only when readOnly). `desk`: a scratch directory.'),
  title: z.string().trim().min(1).describe('A short title for the worker, shown in the cockpit.'),
  brief: z.string().trim().min(1).describe('The worker’s prompt. It usually names a project skill to run.'),
  readOnly: z.boolean().optional().describe('For a `code` worker, a read-only checkout.'),
  reason: reasonField,
});

export const runAgent: SupervisorToolFactory = (ctx) => ({
  description:
    'A move of your own: dispatch one worker with your brief, under the rule supervisor-run, whose tools ' +
    'include evidence_record. Ranked and cut to headroom with every other move.',
  inputSchema: toolSchema(schema),
  handler: () => notBuilt(ctx, 'run_agent'),
});
