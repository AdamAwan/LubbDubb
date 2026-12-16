import { freshReplanRefusal, mergedSince, plannedAt } from '../../plans/freshReplan.js';
import { planIssueNumber } from '../../plans/parts.js';
import type { SupervisorDeps } from '../deps.js';
import { liveFeatureOf } from './features.js';

// → docs/spec/feature-supervisor.md#a-plan-the-code-has-moved-past

type Deps = Pick<SupervisorDeps, 'store' | 'config' | 'events'>;

const LISTED_MAX = 15;

/**
 * Tells each live feature supervisor when the default branch has moved on under a plan of one of its goals that
 * nothing has started on: once for every `stalePlanMerges` merges since the plan was written.
 */
export function flagStalePlans(deps: Deps): void {
  const { store, config, events } = deps;
  const every = config.supervisor.stalePlanMerges;
  if (!config.supervisor.feature || every === 0) return;
  const waiting = store.plans.listPlans().filter((p) => p.status === 'awaiting_approval' || p.status === 'active');
  if (waiting.length === 0) return;
  const closed = store.world.getWorldBaseline()?.closedPullRequests ?? [];
  if (closed.length === 0) return;
  for (const plan of waiting) {
    const goal = planIssueNumber(plan.originRef);
    if (goal === null) continue;
    const feature = liveFeatureOf(deps, goal);
    if (feature === null || freshReplanRefusal(plan, store.plans.listPlanParts(plan.id)) !== null) continue;
    const since = plannedAt(plan, store.plans.listPlanRevisions(plan.id));
    const merged = mergedSince(closed, config.defaultBranch, since);
    const step = Math.floor(merged.length / every);
    if (step === 0) continue;
    const listed = merged.slice(0, LISTED_MAX).map((pr) => ({ number: pr.number, title: pr.title }));
    events.enqueue({
      goal: feature,
      kind: 'plan_stale',
      summary:
        `#${goal}'s plan was written at ${since}, and ${merged.length} pull request(s) have merged into ` +
        `${config.defaultBranch} since; nothing has started on it. Replan it from scratch with replan_goal if they ` +
        'change what it should be, or hold.',
      payload: { goal, plan: plan.id, since, merged: listed, count: merged.length },
      dedupeKey: `plan_stale:${plan.id}:${since}:${step}`,
    });
  }
}
