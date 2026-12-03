import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { shelveWorker as shelve, waitingWorkers } from '../shelves.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';

// → docs/spec/15-shelving.md#shelving

const schema = z.object({
  agent: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('The waiting worker’s agent id. Needed only when more than one worker on the goal is waiting.'),
  reason: reasonField,
});

export const shelveWorker: SupervisorToolFactory = (ctx) => ({
  description:
    'Stop a worker on your goal that is waiting on the operator, so its slot goes to other work. Its branch, ' +
    'worktree and conversation are kept, and its question stays on Needs you; answering it resumes the worker ' +
    'in its own conversation. Use it when the operator has left a question unanswered and other work waits ' +
    'for a slot; keep a worker that is nearly done, or whose answer is likely soon.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'shelve_worker', schema, args);
    if (!parsed.ok) return parsed.result;
    const { goal } = ctx.caller;
    const { deps } = ctx;
    const waiting = waitingWorkers(deps.store, deps.agents, goal, deps.now());
    const { agent, reason } = parsed.value;
    if (waiting.length === 0)
      return refuse(ctx, 'shelve_worker', `no worker on #${goal} is waiting on a question of its own`);
    const worker =
      agent === undefined ? (waiting.length === 1 ? waiting[0] : undefined) : waiting.find((w) => w.agentId === agent);
    if (worker === undefined) {
      const listed = waiting.map((w) => `${w.agentId} "${w.title}" (${w.waitedMinutes}m)`).join('; ');
      return refuse(
        ctx,
        'shelve_worker',
        agent === undefined
          ? `more than one worker on #${goal} is waiting; name one as agent: ${listed}`
          : `${agent} is not a worker waiting on #${goal}; waiting now: ${listed}`,
      );
    }
    const shelved = shelve(deps, worker, goal, reason);
    if (!shelved.ok) return refuse(ctx, 'shelve_worker', shelved.error);
    feedRow(ctx, 'action', `shelved ${worker.title} after ${worker.waitedMinutes}m waiting — ${reason}`);
    deps.triggerCycle();
    return done({ shelved: shelved.shelf.id, card: shelved.shelf.escalationId });
  },
});
