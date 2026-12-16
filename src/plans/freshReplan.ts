import type { FreshReplan, Plan, PlanPart, PullRequest } from '../types.js';
import { liveParts } from './partGroup.js';
import { partHasWork } from './parts.js';

// → docs/spec/planning.md#replanning-from-scratch

const DAY_MS = 24 * 60 * 60_000;

export function storedFreshReplan(raw: string | null | undefined): FreshReplan | null {
  if (raw === null || raw === undefined) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (typeof value.at !== 'string' || typeof value.by !== 'string' || typeof value.why !== 'string') return null;
    return { at: value.at, by: value.by, why: value.why, pending: value.pending === true };
  } catch {
    return null;
  }
}

/** Why this plan cannot be replanned from scratch, or null where it can. */
export function freshReplanRefusal(plan: Pick<Plan, 'status'>, parts: readonly PlanPart[]): string | null {
  if (plan.status === 'planning') return 'a planner is already replanning this goal';
  if (plan.status === 'complete' || plan.status === 'abandoned')
    return `the plan is ${plan.status}; more work on a delivered goal is an instruction on the goal`;
  const started = liveParts(parts).filter(partHasWork);
  if (started.length > 0)
    return (
      `work has started on ${started.map((p) => `"${p.slug}" (${p.status})`).join(', ')}, which a plan written ` +
      'from scratch would orphan — Replan instead, which amends the plan around it'
    );
  return null;
}

/** Why a feature supervisor may not ask for a replan from scratch now: the plan's cooldown, then the feature's day. */
export function featureReplanLimit(
  plan: Pick<Plan, 'freshReplan'>,
  feature: number,
  plans: readonly Pick<Plan, 'freshReplan'>[],
  perDay: number,
  now: number,
): string | null {
  const last = plan.freshReplan;
  if (last && now - Date.parse(last.at) < DAY_MS)
    return `this plan was replanned from scratch at ${last.at}; one a day per plan`;
  const by = `feature #${feature}`;
  const today = plans.filter((p) => p.freshReplan?.by === by && now - Date.parse(p.freshReplan.at) < DAY_MS).length;
  if (today >= perDay)
    return `this feature has replanned ${today} goal(s) from scratch in the last day, the limit (supervisor.featureReplansPerDay)`;
  return null;
}

/** When the plan was last written: what "since" means for a merge to have overtaken it. */
export function plannedAt(plan: Pick<Plan, 'createdAt'>, revisions: readonly { at: string }[]): string {
  return revisions.at(-1)?.at ?? plan.createdAt;
}

/** The pull requests merged into the default branch after the plan was written. */
export function mergedSince(closed: readonly PullRequest[], base: string, since: string): PullRequest[] {
  const from = Date.parse(since);
  return closed.filter(
    (pr) =>
      pr.merged === true &&
      (pr.baseBranch === undefined || pr.baseBranch === base) &&
      pr.closedAt !== undefined &&
      Date.parse(pr.closedAt) > from,
  );
}

/** Appended to the cold `issue-plan` prompt, never interpolated: the planner must not read the old plan. */
export function freshReplanNote(fresh: Pick<FreshReplan, 'by' | 'why'>): string {
  return (
    '\n\n## This is a replan from scratch\n\n' +
    `This goal had a plan, and ${fresh.by === 'operator' ? 'the operator' : fresh.by} asked for it to be planned ` +
    `again from the beginning: ${fresh.why}\n\n` +
    'Nothing was started under the old plan, and it is not shown to you on purpose. Plan from the ticket and the ' +
    'repository as they are now, as though no plan had been written: the code has moved since, and a plan ' +
    'tweaked from the old one carries its stale assumptions forward. Parts of the old plan you do not declare ' +
    'are retired.'
  );
}
