import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';

// → docs/spec/43-review-across-parts.md#deciding

const schema = z.object({
  decisions: z
    .string()
    .trim()
    .min(1)
    .max(6000)
    .describe(
      'The whole standing set, not a change to the last one: what you decided on each point that spans more than ' +
        'one of the goal’s pull requests, which pull request makes which change, and anything a thread asked for ' +
        'that you decided against, with why. Every review worker on the goal is given this text.',
    ),
  reason: reasonField,
});

export const reviewDecide: SupervisorToolFactory = (ctx) => ({
  description:
    'Record your decisions on the review across your goal’s open pull requests. While the goal has two or more ' +
    'open pull requests with unhandled review threads, no review worker runs until your decisions cover every one ' +
    'of those threads. Read every thread on every pull request first (goal_read), decide each point once, then ' +
    'call this. A new thread, or a reply on one you decided, opens a new round: call it again with the whole set.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'review_decide', schema, args);
    if (!parsed.ok) return parsed.result;
    const { deps, caller } = ctx;
    const round = deps.menu.roundFor(caller.goal);
    if (round === null)
      return refuse(
        ctx,
        'review_decide',
        'your goal has no review round: it needs two or more open pull requests and an unhandled thread on one of them',
      );
    const decision = deps.store.supervisor.reviewDecisions.record({
      goal: caller.goal,
      decisions: parsed.value.decisions,
      covers: round.threads.map((t) => t.ref),
      reason: parsed.value.reason,
    });
    feedRow(
      ctx,
      'decided',
      `review decisions across ${round.prs.map((n) => `#${n}`).join(', ')}: ${parsed.value.reason}`,
    );
    deps.triggerCycle();
    return done({ decision: decision.id, covers: round.threads.length });
  },
});
