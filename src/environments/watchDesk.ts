import type { ErrorRecorder } from '../errorLog.js';
import type { Store } from '../store/store.js';
import type { GoalWatch, WatchWindow } from '../types.js';
import { observationAsk, type EnvironmentObserver } from './observer.js';
import type { WatchPeriod } from './watchResult.js';
import type { EnvironmentConfig } from './policy.js';
import { watchFindings, watchWindowReadings } from './watchFinding.js';
import { watchCheckVerdict } from './watchVerdict.js';
import { dueWindows, openableArrivals, settlingWindows, watchWindowMs } from './watchWindow.js';
import { exposureFloor, exposureShortfall, watchPeriod } from './exposure.js';
import { landedCommits } from './landings.js';
import { resolveWatchSource } from './watchSource.js';
import { watchHold } from '../validation/watchAuthoring.js';
import { openWatchAsks, type WatchAsks } from './watchAsks.js';
import { exposureCommand } from './readingExtensions.js';

// → docs/spec/24-environments.md

interface WatchDeskDeps {
  store: Store;
  environments: readonly EnvironmentConfig[];
  observer: EnvironmentObserver;
  probeIntervalMs: number;
  watchIntervalMs: number;
  /** The readings only a person can take: asked for as windows close, settled as grace runs out. */
  asks: Pick<WatchAsks, 'pass'>;
  errors?: ErrorRecorder;
  now?: () => number;
}

export class WatchDesk {
  private readonly now: () => number;

  constructor(private readonly deps: WatchDeskDeps) {
    this.now = deps.now ?? (() => Date.now());
  }

  /** @public the pass `EnvironmentDesk` runs below its own arrival pass */
  async run(): Promise<void> {
    if (!this.deps.environments.some((e) => e.watch !== undefined)) return;
    this.open();
    this.settle();
    const { store, errors } = this.deps;
    let windows: WatchWindow[];
    let checks: GoalWatch[];
    try {
      windows = store.watches.listWatchWindows();
      checks = store.watches.listGoalWatches();
    } catch (err) {
      errors?.record({ source: 'cycle', message: `reading watch windows failed: ${(err as Error).message}` });
      return;
    }
    this.deps.asks.pass({ windows, checks });
    await this.read(windows, checks);
    this.file(checks);
  }

  private file(checks: readonly GoalWatch[]): void {
    const { store, errors } = this.deps;
    try {
      const steps = watchFindings({
        readings: watchWindowReadings({
          windows: store.watches.listWatchWindows(),
          checks,
          readings: store.watches.listLatestWatchReadings(),
          environments: this.deps.environments,
          waiting: openWatchAsks(store),
        }),
        existing: store.humanTasks.listHumanTasksOfKind('watch'),
      });
      for (const step of steps) {
        if (step.kind === 'file')
          store.humanTasks.recordHumanTask({
            title: step.title,
            detail: step.detail,
            originRef: step.originRef,
            kind: 'watch',
            agentId: null,
            taskId: null,
          });
        else if (step.kind === 'reopen') store.humanTasks.reopenHumanTask(step.taskId, step.detail);
        else store.humanTasks.settleHumanTask(step.taskId, step.status, step.resolution);
      }
    } catch (err) {
      errors?.record({ source: 'cycle', message: `filing watch findings failed: ${(err as Error).message}` });
    }
  }

  private open(): void {
    const { store, errors } = this.deps;
    try {
      const arrivals = store.environments.listGoalArrivals().filter((a) => a.watchedAt === null);
      if (arrivals.length === 0) return;
      const declared = new Set(store.watches.listWatchedGoalRefs());
      const records = new Map(store.watches.listWatchPlanRecords().map((r) => [r.goalRef, r]));
      let delivered: Set<string> | null = null;
      const held = (goalRef: string): boolean =>
        watchHold({
          record: records.get(goalRef) ?? null,
          hasLiveChecks: declared.has(goalRef),
          planned: () => store.plans.getPlanByOrigin(goalRef) !== null,
          delivered: () =>
            (delivered ??= new Set(store.verdicts.listDeliveries().map((d) => d.originRef))).has(goalRef),
        }) !== null;
      for (const { arrival, settlesAt, hold } of openableArrivals({
        arrivals,
        environments: this.deps.environments,
        declared,
        held,
        acceptedAt: (goalRef) => records.get(goalRef)?.acceptedAt ?? null,
        probeIntervalMs: this.deps.probeIntervalMs,
        now: this.now(),
      })) {
        if (hold) continue;
        if (settlesAt !== null)
          store.watches.openWatchWindow({
            goalRef: arrival.goalRef,
            environment: arrival.environment,
            openedAt: arrival.arrivedAt,
            settlesAt,
          });
        store.environments.markArrivalWatched(arrival.goalRef, arrival.environment);
      }
    } catch (err) {
      errors?.record({ source: 'cycle', message: `opening watch windows failed: ${(err as Error).message}` });
    }
  }

  private settle(): void {
    const { store, errors } = this.deps;
    try {
      for (const window of settlingWindows(store.watches.listWatchWindows(), this.now()))
        store.watches.settleWatchWindow(window.goalRef, window.environment);
    } catch (err) {
      errors?.record({ source: 'cycle', message: `settling watch windows failed: ${(err as Error).message}` });
    }
  }

  private async read(windows: readonly WatchWindow[], checks: readonly GoalWatch[]): Promise<void> {
    const { store, errors } = this.deps;
    let due: WatchWindow[];
    try {
      due = dueWindows({
        windows,
        readings: store.watches.listLatestWatchReadings(),
        watchIntervalMs: this.deps.watchIntervalMs,
        now: this.now(),
      });
    } catch (err) {
      errors?.record({ source: 'cycle', message: `choosing watch windows to read failed: ${(err as Error).message}` });
      return;
    }
    const byName = new Map(this.deps.environments.map((e) => [e.name, e]));
    const landings = store.environments.listGoalLandings();
    for (const opened of due) {
      const environment = byName.get(opened.environment);
      if (environment?.watch === undefined) continue;
      const mine = checks.filter((c) => c.originRef === opened.goalRef);
      if (mine.length === 0 || nothingToRead(environment, opened, mine)) continue;
      const commits = landedCommits(landings, opened.goalRef);
      let window: WatchWindow | null;
      try {
        window = await this.exposed(environment, opened, mine, commits);
      } catch (err) {
        errors?.record({
          source: 'cycle',
          message: `reading exposure on ${opened.environment} for ${opened.goalRef} failed: ${(err as Error).message}`,
        });
        continue;
      }
      if (window === null) continue;
      const period = watchPeriod(window, new Date(this.now()).toISOString());
      for (const check of mine) {
        try {
          await this.readCheck(environment, window, check, period, commits);
        } catch (err) {
          errors?.record({
            source: 'cycle',
            message: `reading ${check.id} on ${window.environment} for ${window.goalRef} failed: ${(err as Error).message}`,
          });
        }
      }
    }
  }

  /**
   * The window to read, or null where the rollout has not reached enough of the environment — in which
   * case every check is recorded `unknown` and no query is run. → docs/spec/29-post-deploy-watch.md#exposure
   */
  private async exposed(
    environment: EnvironmentConfig,
    window: WatchWindow,
    checks: readonly GoalWatch[],
    commits: readonly string[],
  ): Promise<WatchWindow | null> {
    const exposure = environment.watch!.exposure;
    if (exposure === undefined) return window;
    const reading = await this.deps.observer.exposure({
      environment: environment.name,
      command: exposureCommand(environment),
      commits,
    });
    const shortfall = exposureShortfall(environment.name, reading, exposureFloor(environment));
    if (shortfall !== null) {
      for (const check of checks)
        this.deps.store.watches.recordWatchReading({
          goalRef: window.goalRef,
          environment: window.environment,
          checkId: check.id,
          value: null,
          verdict: 'unknown',
          rows: null,
          detail: shortfall,
        });
      return null;
    }
    if (window.exposedAt !== null) return window;
    const now = this.now();
    const exposedAt = new Date(now).toISOString();
    const settlesAt = new Date(now + watchWindowMs(environment)).toISOString();
    this.deps.store.watches.markWatchWindowExposed(window.goalRef, window.environment, exposedAt, settlesAt);
    return { ...window, exposedAt, settlesAt };
  }

  private async readCheck(
    environment: EnvironmentConfig,
    window: WatchWindow,
    check: GoalWatch,
    period: WatchPeriod,
    commits: readonly string[],
  ): Promise<void> {
    const resolved = resolveWatchSource(environment, check);
    if (resolved.operator !== null) return;
    if (resolved.source === null) {
      this.deps.store.watches.recordWatchReading({
        goalRef: window.goalRef,
        environment: window.environment,
        checkId: check.id,
        value: null,
        verdict: 'unknown',
        rows: null,
        detail: resolved.refusal,
      });
      return;
    }
    const ask = { ...observationAsk(environment.name, resolved.source, check.id, period), commits };
    const presence =
      check.presence === null
        ? null
        : await this.deps.observer.observe({ ...ask, query: check.presence, kind: 'presence' });
    const silent = presence !== null && (presence.rows === null || presence.rows.length === 0);
    const reading = silent
      ? presence!
      : await this.deps.observer.observe({
          ...ask,
          query: check.query,
          kind: check.kind === 'measure' ? 'measure' : 'signal',
        });
    const verdict = watchCheckVerdict({ check, environment: environment.name, presence, reading });
    this.deps.store.watches.recordWatchReading({
      goalRef: window.goalRef,
      environment: window.environment,
      checkId: check.id,
      value: reading.value,
      ...verdict,
    });
  }
}

/** Every check reads through a person and exposure needs no probe: the harness has nothing to put to the window. */
function nothingToRead(environment: EnvironmentConfig, window: WatchWindow, checks: readonly GoalWatch[]): boolean {
  if (environment.watch?.exposure !== undefined && window.exposedAt === null) return false;
  return checks.every((c) => resolveWatchSource(environment, c).operator !== null);
}
