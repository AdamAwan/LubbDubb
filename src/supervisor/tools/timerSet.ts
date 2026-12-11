import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { timerRefusal } from '../timers.js';
import { awaitingArrival } from '../watch.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';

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
  handler: (args) => {
    const parsed = parseArgs(ctx, 'timer_set', schema, args);
    if (!parsed.ok) return parsed.result;
    const { inMinutes, note, reason } = parsed.value;
    const { deps, caller } = ctx;
    const store = deps.store.supervisor;
    const now = deps.now();
    const why = timerRefusal({
      now,
      inMinutes,
      pending: store.pendingTimers(caller.goal).length,
      watchLimitAt: store.get(caller.goal)?.watchLimitAt ?? null,
      awaitingArrival: awaitingArrival(deps, caller.goal),
    });
    if (why !== null) return refuse(ctx, 'timer_set', why);
    const timer = store.addTimer({
      goal: caller.goal,
      dueAt: new Date(now.getTime() + inMinutes * 60_000).toISOString(),
      note,
    });
    feedRow(ctx, 'decided', `timer in ${inMinutes} min: ${note} — ${reason}`);
    return done({ timer: timer.id, dueAt: timer.dueAt });
  },
});
