import { issueOriginRef } from '../issueOrigins.js';
import type { Store } from '../store/store.js';
import { readLabel } from '../sources/condition.js';
import type { WatchFeature, WatchGoal, WatchPayload } from '../wire.js';

// → docs/spec/04-post-merge.md

const OUTCOMES = [
  ['not proven', 'not_proven'],
  ['regressed', 'regressed'],
  ['proven', 'proven'],
] as const;

const FEATURE_WINDOW_MS = 14 * 86_400_000;
const FEATURE_RUNS = 400;

export function watchBoard(store: Store, now: number = Date.now()): WatchPayload {
  const arrivals = store.environments.listGoalArrivals();
  const landings = store.environments.listGoalLandings();
  const verdicts = store.humanTasks.listHumanTasksOfKind('outcome');
  const goals: WatchGoal[] = [];
  for (const supervisor of store.supervisor.list()) {
    const ref = issueOriginRef('root', supervisor.goal);
    const merged = landings
      .filter((l) => l.goalRef === ref && l.onIntegration !== false)
      .map((l) => l.mergedAt ?? l.recordedAt)
      .sort();
    if (supervisor.watchStartedAt === null && merged.length === 0) continue;
    const task = verdicts
      .filter((t) => t.originRef === ref && t.status !== 'declined')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    const outcome = task === undefined ? undefined : OUTCOMES.find(([said]) => task.title.includes(`: ${said},`))?.[1];
    goals.push({
      goal: supervisor.goal,
      feature: store.features.featureOf(supervisor.goal)?.feature ?? null,
      status: supervisor.status,
      watchStartedAt: supervisor.watchStartedAt,
      watchLimitAt: supervisor.watchLimitAt,
      mergedAt: merged[0] ?? null,
      arrivals: arrivals
        .filter((a) => a.goalRef === ref)
        .map((a) => ({ environment: a.environment, arrivedAt: a.arrivedAt })),
      proofPlan: store.supervisor.newestProofPlan(supervisor.goal),
      evidence: store.supervisor.listEvidence(supervisor.goal),
      timers: store.supervisor.pendingTimers(supervisor.goal),
      verdict:
        task === undefined || outcome === undefined
          ? null
          : { taskId: task.id, outcome, title: task.title, open: task.status === 'open' },
    });
  }
  goals.sort((a, b) => (b.watchStartedAt ?? b.mergedAt ?? '').localeCompare(a.watchStartedAt ?? a.mergedAt ?? ''));
  return { goals, features: watchFeatures(store, goals, now), featureWindowMs: FEATURE_WINDOW_MS };
}

function watchFeatures(store: Store, goals: readonly WatchGoal[], now: number): WatchFeature[] {
  const since = new Date(now - FEATURE_WINDOW_MS).toISOString();
  const keys = new Set([
    ...goals.flatMap((g) => (g.feature === null ? [] : [g.feature])),
    ...store.features.features().filter((f) => store.reads.activeStanding(f).length > 0),
  ]);
  return [...keys].map((feature) => ({
    feature,
    reads: store.reads.activeStanding(feature).map((read) => ({
      id: read.id,
      label: readLabel(read.spec),
      reason: read.reason,
      everyMinutes: read.everyMinutes,
      handedFrom: read.handedFrom,
      readings: store.reads
        .standingRuns(read.id, FEATURE_RUNS)
        .filter((r) => r.startedAt >= since)
        .reverse()
        .map((r) => ({ id: r.id, at: r.startedAt, verdict: r.verdict, seen: r.seen, summary: r.summary })),
    })),
  }));
}
