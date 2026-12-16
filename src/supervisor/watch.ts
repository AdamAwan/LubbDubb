import { issueOriginRef } from '../issueOrigins.js';
import type { GoalArrival, GoalLanding, HumanTask } from '../types.js';
import type { SupervisorDeps } from './deps.js';

// → docs/spec/post-merge.md#the-maximum-watch

export function watchStart(input: {
  arrivals: readonly Pick<GoalArrival, 'arrivedAt'>[];
  landings: readonly Pick<GoalLanding, 'mergedAt' | 'recordedAt'>[];
  environmentsConfigured: boolean;
}): string | null {
  const arrived = earliest(input.arrivals.map((a) => a.arrivedAt));
  if (arrived !== null || input.environmentsConfigured) return arrived;
  return earliest(input.landings.map((l) => l.mergedAt ?? l.recordedAt));
}

/**
 * Delivered, merged, and not yet in any environment: the `arrived` event is what wakes the
 * supervisor next, so a timer would only poll for it.
 */
export function awaitingArrival(deps: Pick<SupervisorDeps, 'store' | 'config'>, goal: number): boolean {
  const { store, config } = deps;
  if (config.environments.length === 0) return false;
  if (store.supervisor.get(goal)?.watchStartedAt != null) return false;
  const goalRef = issueOriginRef('root', goal);
  if (store.verdicts.getDelivery(goalRef) === null) return false;
  const merged = store.environments.listGoalLandings().some((l) => l.goalRef === goalRef && l.onIntegration !== false);
  return merged && !store.environments.listGoalArrivals().some((a) => a.goalRef === goalRef);
}

export function watchLimitAt(startedAt: string, maxWatchMs: number): string {
  return new Date(Date.parse(startedAt) + maxWatchMs).toISOString();
}

export function watchLimitReached(limitAt: string | null, now: Date): boolean {
  return limitAt !== null && now.getTime() >= Date.parse(limitAt);
}

function earliest(times: readonly string[]): string | null {
  const valid = times.filter((t) => Number.isFinite(Date.parse(t)));
  if (valid.length === 0) return null;
  return valid.reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a));
}

export function startWatches(deps: Pick<SupervisorDeps, 'store' | 'config'>): void {
  const { store, config } = deps;
  const unstarted = store.supervisor.list().filter((s) => s.watchStartedAt === null);
  if (unstarted.length === 0) return;
  const arrivals = store.environments.listGoalArrivals();
  const landings = store.environments.listGoalLandings();
  for (const supervisor of unstarted) {
    const goalRef = issueOriginRef('root', supervisor.goal);
    const startedAt = watchStart({
      arrivals: arrivals.filter((a) => a.goalRef === goalRef),
      landings: landings.filter((l) => l.goalRef === goalRef && l.onIntegration !== false),
      environmentsConfigured: config.environments.length > 0,
    });
    if (startedAt === null) continue;
    store.supervisor.setWatch(supervisor.goal, startedAt, watchLimitAt(startedAt, config.supervisor.maxWatchMs));
  }
}

export function raiseWatchLimits(
  deps: Pick<SupervisorDeps, 'store' | 'events' | 'now'>,
  raised: Map<number, string | null>,
): void {
  const now = deps.now();
  for (const supervisor of deps.store.supervisor.list()) {
    if (!watchLimitReached(supervisor.watchLimitAt, now)) continue;
    if (raised.get(supervisor.goal) === supervisor.watchLimitAt) continue;
    deps.events.enqueue({
      goal: supervisor.goal,
      kind: 'watch_limit',
      summary: `the maximum watch ended at ${supervisor.watchLimitAt}: propose a verdict or ask`,
      payload: { watchStartedAt: supervisor.watchStartedAt, watchLimitAt: supervisor.watchLimitAt },
      dedupeKey: `watch_limit:${supervisor.goal}`,
    });
    raised.set(supervisor.goal, supervisor.watchLimitAt);
  }
}

export type WatchExtension = { ok: true; watchLimitAt: string } | { ok: false; status: 404 | 409; error: string };

/** The operator's per-goal answer to production arriving late. → docs/spec/post-merge.md#extending-the-maximum-watch */
export function extendWatch(
  deps: Pick<SupervisorDeps, 'store' | 'config' | 'events' | 'now'>,
  goal: number,
  input: { note: string; environment?: string },
): WatchExtension {
  const { store, config } = deps;
  const supervisor = store.supervisor.get(goal);
  if (supervisor === null) return { ok: false, status: 404, error: 'that goal has no supervisor' };
  if (supervisor.watchStartedAt === null)
    return { ok: false, status: 409, error: 'that goal has not started its watch, so there is no limit to move' };
  const now = deps.now();
  const goalRef = issueOriginRef('root', goal);
  const from =
    input.environment === undefined
      ? now.toISOString()
      : store.environments.listGoalArrivals().find((a) => a.goalRef === goalRef && a.environment === input.environment)
          ?.arrivedAt;
  if (from === undefined) return { ok: false, status: 404, error: `that goal has not arrived in ${input.environment}` };
  const limitAt = watchLimitAt(from, config.supervisor.maxWatchMs);
  if (watchLimitReached(limitAt, now))
    return { ok: false, status: 409, error: `a limit measured from ${from} would already have ended, at ${limitAt}` };
  if (supervisor.watchLimitAt !== null && Date.parse(limitAt) <= Date.parse(supervisor.watchLimitAt))
    return {
      ok: false,
      status: 409,
      error: `the limit already ends at ${supervisor.watchLimitAt}, not before ${limitAt}`,
    };
  store.supervisor.extendWatch(goal, limitAt, input.note);
  deps.events.enqueue({
    goal,
    kind: 'watch_extended',
    summary: `the operator extended the maximum watch to ${limitAt}: ${input.note}`,
    payload: { watchLimitAt: limitAt, from, note: input.note },
  });
  return { ok: true, watchLimitAt: limitAt };
}

const OUTCOMES = [
  ['not proven', 'not_proven'],
  ['regressed', 'regressed'],
  ['proven', 'proven'],
] as const;

export type WatchVerdictOutcome = (typeof OUTCOMES)[number][1];

/** The goal's newest standing outcome verdict, read from the `outcome` bench row's title. */
export function watchVerdict(
  outcomeTasks: readonly HumanTask[],
  goalRef: string,
): { task: HumanTask; outcome: WatchVerdictOutcome } | null {
  const task = outcomeTasks
    .filter((t) => t.originRef === goalRef && t.status !== 'declined')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const outcome = task === undefined ? undefined : OUTCOMES.find(([said]) => task.title.includes(`: ${said},`))?.[1];
  return task === undefined || outcome === undefined ? null : { task, outcome };
}
