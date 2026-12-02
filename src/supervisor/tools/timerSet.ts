import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { notBuilt, reasonField, type SupervisorToolFactory } from './context.js';

// → docs/spec/04-post-merge.md#timers

const schema = z.object({
  inMinutes: z
    .number()
    .int()
    .min(5)
    .max(14 * 24 * 60)
    .describe('Minutes from now: at least 5, at most 14 days, and not past the goal’s maximum watch.'),
  note: z.string().trim().min(1).describe('What to do when it fires, for your own later turn.'),
  reason: reasonField,
});

export const timerSet: SupervisorToolFactory = (ctx) => ({
  description: 'Wake me later. A goal holds at most five pending timers.',
  inputSchema: toolSchema(schema),
  handler: () => notBuilt(ctx, 'timer_set'),
});
