import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { done, feedRow, type SupervisorToolFactory } from './context.js';

// → docs/spec/02-supervisor.md#tools

export const goalRead: SupervisorToolFactory = (ctx) => ({
  description:
    'Read the goal as the harness holds it: the issue, its plan, pull requests and workers, what you have ' +
    'picked and not yet seen executed, your timers, the proof plan and its evidence, the moves on offer now, and the review round across your pull requests with ' +
    'your newest review decisions.',
  inputSchema: toolSchema(z.object({})),
  handler: () => {
    const { deps, caller } = ctx;
    const goal = caller.goal;
    const store = deps.store.supervisor;
    const menu = deps.menu.menuFor(goal);
    const evidence = store.listEvidence(goal);
    feedRow(ctx, 'read', `the goal, ${menu.length} offered moves and ${evidence.length} readings`);
    return done({
      goal: deps.goalView(goal),
      supervisor: store.get(goal),
      picks: store.pendingPicks(goal),
      timers: store.pendingTimers(goal),
      proofPlan: store.newestProofPlan(goal),
      evidence,
      menu,
      reviewRound: deps.menu.roundFor(goal),
      reviewDecisions: deps.store.supervisor.reviewDecisions.newest(goal),
    });
  },
});
