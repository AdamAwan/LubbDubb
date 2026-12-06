import { EventEmitter } from 'node:events';
import { nanoid } from 'nanoid';
import { Heartbeat } from './heartbeat.js';
import type { Connector } from './integrations/connector.js';
import type { DispatchResult, Dispatcher } from './dispatcher/dispatcher.js';
import { buildDispatchInputs } from './dispatcher/dispatchInputs.js';
import { deliverySignalQuery } from './delivery/delivery.js';
import type { ActionExecutor, ExecutionSummary } from './executor/actionExecutor.js';
import type { RuntimeControl } from './runtimeControl.js';
import { diffWorlds } from './world/worldDiff.js';
import { recordWorldSendBacks } from './insights/sendBackSightings.js';
import { recordCheckVerdicts } from './insights/checkSightings.js';
import { buildReadPlan, type ReadLanes } from './world/readPlan.js';

import type { AgentModels } from './agents/modelPolicy.js';
import type { RunwayDesk } from './supply/runwayDesk.js';
import type { IssuePickupPolicy } from './dispatcher/issuePickup.js';
import { DEFAULT_COOLDOWN } from './dispatcher/dispatchCooldown.js';
import { investigationStandings } from './intake/investigation.js';
import { blockedGoals } from './escalation/blocked.js';
import type { Action, IssueRun, RemoteRunBrief, WorldEvent, WorldSnapshot } from './types.js';
import { applyThreadReopens } from './pr/prThreads.js';
import { runPulse, type PulseDeps, type PulsePhase } from './system/pulseDesks.js';
import type { UpcomingPlan } from './wire.js';
import { isActiveTask } from './tasks.js';
import type { GoalIntake } from './discussions/subject.js';
import { dispatchView, type CycleReadings } from './harnessCycleReadings.js';
import { CycleStopwatch, type TimingLedger } from './runtimeHealth.js';

// → docs/spec/04-harness-cycle.md

const READ_PLAN_EVENTS = 200;

/**
 * How long a cycle may be in flight before the watchdog calls it stuck: whichever is longer of ten
 * heartbeats and five minutes. → docs/spec/04-harness-cycle.md#when-a-cycle-does-not-come-back
 */
const STUCK_CYCLE_HEARTBEATS = 10;
const STUCK_CYCLE_FLOOR_MS = 5 * 60_000;

interface HarnessDeps extends PulseDeps {
  connector: Connector;
  dispatcher: Dispatcher;
  executor: ActionExecutor;
  heartbeatIntervalMs: number;
  idleHeartbeatIntervalMs: number;
  readLanes: ReadLanes;
  timings: TimingLedger;
  /** Overrides the derived stuck-cycle threshold. Injected by tests; nothing else sets it. */
  stuckCycleAfterMs?: number;
  runtime: RuntimeControl;
  prWatchLabel: string;
  modelPins?: { labelPrefix: string; models: AgentModels };
  featureStandings?: () => { number: number; title: string; key: string; lines: string[] }[];
  upNextOverrideTtlMs: number;
  runway?: RunwayDesk;
  issuePickup?: IssuePickupPolicy;
  localRun?: { noteAlive(): void };
  remoteRuns?: () => RemoteRunBrief[];
  /** Some environment declares a `watch`; the pulse reads the watch's records only then. */
  watched?: boolean;
  /** → docs/spec/40-discussions.md */
  goalIntake?: () => GoalIntake;
  recovery?: { pendingCount(): number };
}

type CycleSource = 'timer' | 'manual' | 'boot' | 'local';

export interface CycleReport {
  cycleId: string;
  source: CycleSource;
  readWorld: boolean;
  nextIntervalMs: number;
  rationale: string;
  summary: ExecutionSummary;
  at: string;
}

export interface CycleStanding {
  cycleId: string;
  source: CycleSource;
  startedAt: string;
  elapsedMs: number;
  where: string;
  overdue: boolean;
}

export function cycleRan(report: CycleReport): boolean {
  return report.cycleId.startsWith('cyc_');
}

interface HarnessEvents {
  'cycle:start': [{ cycleId: string; source: string }];
  'cycle:end': [CycleReport];
  'world:events': [{ events: WorldEvent[] }];
}

export class Harness extends EventEmitter {
  private readonly heartbeat: Heartbeat;
  private cycleInFlight = false;
  private inFlight: {
    cycleId: string;
    source: CycleSource;
    startedMs: number;
    where: string;
    watchdog: NodeJS.Timeout | null;
    watch: CycleStopwatch;
  } | null = null;
  private pendingManual = false;
  private idleWaiters: (() => void)[] = [];
  private stopped = false;
  private prevWorld: WorldSnapshot | null = null;
  private lastPlan: UpcomingPlan | null = null;

  get upcoming(): UpcomingPlan | null {
    return this.lastPlan;
  }

  /**
   * The cycle in flight, if there is one, and where in it the harness is sitting. Null between
   * cycles. → docs/spec/04-harness-cycle.md#when-a-cycle-does-not-come-back
   *
   * @public — read by the `fleet_status` MCP tool.
   */
  get inFlightCycle(): CycleStanding | null {
    const flight = this.inFlight;
    if (!flight) return null;
    const elapsedMs = Date.now() - flight.startedMs;
    return {
      cycleId: flight.cycleId,
      source: flight.source,
      startedAt: new Date(flight.startedMs).toISOString(),
      elapsedMs,
      where: flight.where,
      overdue: elapsedMs >= this.stuckAfterMs(),
    };
  }

  private stuckAfterMs(): number {
    return (
      this.deps.stuckCycleAfterMs ??
      Math.max(this.deps.heartbeatIntervalMs * STUCK_CYCLE_HEARTBEATS, STUCK_CYCLE_FLOOR_MS)
    );
  }

  private at(where: string): void {
    if (this.inFlight) this.inFlight.where = where;
  }

  private markPass(phase: PulsePhase): (pass: string | null) => void {
    return (pass) => {
      this.at(pass === null ? `the ${phase} phase` : `pass "${pass}" of the ${phase} phase`);
      this.inFlight?.watch.mark(phase, pass);
    };
  }

  private async timed<T>(where: string, phase: string, step: string, run: () => Promise<T>): Promise<T> {
    this.at(where);
    this.inFlight?.watch.mark(phase, step);
    try {
      return await run();
    } finally {
      this.inFlight?.watch.mark(phase, null);
    }
  }

  constructor(private readonly deps: HarnessDeps) {
    super();
    this.heartbeat = new Heartbeat(
      () => this.intervalMs(),
      async (source) => {
        await this.runCycle(source);
      },
    );
  }

  private busy = true;

  private intervalMs(): number {
    const { heartbeatIntervalMs, idleHeartbeatIntervalMs } = this.deps;
    return this.busy ? heartbeatIntervalMs : Math.max(idleHeartbeatIntervalMs, heartbeatIntervalMs);
  }

  /**
   * Whether the harness is on its own clock. Between-cycles work — warming a worktree slot for the
   * queue — has nowhere to happen without it: a single `runCycle` has no "between".
   *
   * @public — read by the prewarm desk's gate in {@link buildSystem}.
   */
  get running(): boolean {
    return this.onClock;
  }

  private onClock = false;

  start(): void {
    this.onClock = true;
    this.heartbeat.start();
  }

  stop(): void {
    this.onClock = false;
    this.stopped = true;
    this.pendingManual = false;
    this.heartbeat.stop();
  }

  /**
   * A cycle that never returns takes the heartbeat with it: `Heartbeat` re-arms its timer only once
   * `onTick` settles, so nothing else is left to notice. The watchdog is the one thing that still
   * fires. → docs/spec/04-harness-cycle.md#when-a-cycle-does-not-come-back
   */
  private armWatchdog(): void {
    const flight = this.inFlight;
    if (!flight) return;
    const afterMs = this.stuckAfterMs();
    flight.watchdog = setTimeout(() => {
      flight.watchdog = null;
      if (this.inFlight !== flight) return;
      this.deps.errors.record({
        source: 'cycle',
        message:
          `Cycle ${flight.cycleId} (${flight.source}) has not returned after ${Math.round(afterMs / 1000)}s — ` +
          `it is stuck at ${flight.where}. No cycle can start behind it, so nothing is being dispatched.`,
        detail: null,
      });
    }, afterMs);
    flight.watchdog.unref?.();
  }

  async runCycle(source: CycleSource = 'manual'): Promise<CycleReport> {
    this.deps.localRun?.noteAlive();
    const declined = this.declined(source);
    if (declined) return declined;
    const cached = source === 'local' ? (this.prevWorld ?? this.deps.store.world.getWorldBaseline()) : null;
    if (source === 'local' && cached === null) {
      return this.skipped(
        'unbaselined',
        source,
        "no world baseline: a local cycle decides against the last real cycle's reading, and there is none yet",
      );
    }
    const readWorld = cached === null;
    this.cycleInFlight = true;
    const cycleId = `cyc_${nanoid(8)}`;
    this.inFlight = {
      cycleId,
      source,
      startedMs: Date.now(),
      where: 'starting',
      watchdog: null,
      watch: new CycleStopwatch(this.deps.timings, cycleId, source),
    };
    this.armWatchdog();
    this.emit('cycle:start', { cycleId, source });
    try {
      return await this.pulseCycle(cycleId, source, cached, readWorld);
    } catch (err) {
      this.deps.errors.record({
        source: 'cycle',
        message: `Cycle ${cycleId} (${source}) failed: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
      const report: CycleReport = {
        cycleId,
        source,
        readWorld,
        nextIntervalMs: this.intervalMs(),
        rationale: `cycle failed: ${(err as Error).message}`,
        summary: { cycleId, executed: 0, deferred: 0, rejected: 0 },
        at: new Date().toISOString(),
      };
      this.emit('cycle:end', report);
      return report;
    } finally {
      this.endCycle();
    }
  }

  private endCycle(): void {
    const flight = this.inFlight;
    if (flight !== null) {
      flight.watch.finish(new Date().toISOString());
      if (flight.watchdog) clearTimeout(flight.watchdog);
    }
    this.inFlight = null;
    this.cycleInFlight = false;
    if (this.pendingManual && !this.stopped) {
      this.pendingManual = false;
      void this.runCycle('manual');
    }
    if (!this.cycleInFlight) this.settleIdle();
  }

  /** → docs/spec/04-harness-cycle.md#a-route-starts-its-cycle-and-replies */
  startCycle(source: CycleSource = 'manual'): void {
    this.runCycle(source).catch((err: unknown) => {
      this.deps.errors.record({
        source: 'cycle',
        message: `A ${source} cycle started in the background failed: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
    });
  }

  /** → docs/spec/04-harness-cycle.md#a-route-starts-its-cycle-and-replies */
  idle(): Promise<void> {
    if (!this.cycleInFlight) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private settleIdle(): void {
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const resolve of waiters) resolve();
  }

  private declined(source: CycleSource): CycleReport | null {
    if (this.stopped) return this.skipped('stopped', source, 'the harness is shutting down');
    const awaiting = this.deps.recovery?.pendingCount() ?? 0;
    if (awaiting > 0) {
      return this.skipped('held', source, `held: ${awaiting} agent(s) from the previous run await a recovery decision`);
    }
    if (!this.cycleInFlight) return null;
    if (source === 'manual') this.pendingManual = true;
    const standing = this.inFlightCycle;
    return this.skipped(
      'coalesced',
      source,
      standing?.overdue === true
        ? `cycle ${standing.cycleId} has been running for ${Math.round(standing.elapsedMs / 1000)}s at ${standing.where}`
        : 'cycle already running',
    );
  }

  private skipped(cycleId: string, source: CycleSource, rationale: string): CycleReport {
    return {
      cycleId,
      source,
      readWorld: false,
      nextIntervalMs: this.intervalMs(),
      rationale,
      summary: { cycleId, executed: 0, deferred: 0, rejected: 0 },
      at: new Date().toISOString(),
    };
  }

  private async observe(cached: WorldSnapshot | null, readWorld: boolean): Promise<WorldSnapshot> {
    const { store } = this.deps;
    const planFrom = readWorld ? (this.prevWorld ?? store.world.getWorldBaseline()) : null;
    const readPlan = readWorld
      ? buildReadPlan({
          previous: planFrom,
          tasks: planFrom === null ? [] : store.tasks.listTasksTouchedSince(isoInstant(planFrom.takenAt)),
          events: store.world.listWorldEvents(READ_PLAN_EVENTS),
          now: Date.now(),
          lanes: this.deps.readLanes,
        })
      : undefined;
    const observed =
      cached ?? (await this.timed('reading the world', 'read', 'world', () => this.deps.connector.getState(readPlan)));
    const previousWorld = readWorld ? (this.prevWorld ?? store.world.getWorldBaseline()) : observed;
    if (readWorld) this.recordWorldChanges(store, observed, previousWorld);
    const world = applyThreadReopens(observed, store.threadReopens.prThreadReopens());
    await runPulse('reconcile', this.deps, { world, previousWorld, readWorld }, readWorld, this.markPass('reconcile'));
    return world;
  }

  private async pulseCycle(
    cycleId: string,
    source: CycleSource,
    cached: WorldSnapshot | null,
    readWorld: boolean,
  ): Promise<CycleReport> {
    const { store } = this.deps;
    const world = await this.observe(cached, readWorld);
    const r = await this.pulseAndRead(world, readWorld);
    const issueRuns = store.runs.listIssueRuns();
    const { hiddenPrs, retainedIssues, dispatchWorld } = dispatchView(world, this.deps.prWatchLabel, issueRuns);

    const featureStandings = this.deps.featureStandings?.() ?? [];

    const prReviews = store.prReviews.listPrReviews();
    const prReviewRoutes = store.prReviewRoutes.listPrReviewRoutes();
    await runPulse(
      'afterReviews',
      this.deps,
      { dispatchWorld, prReviews, prReviewRoutes },
      readWorld,
      this.markPass('afterReviews'),
    );

    const plan = await this.timed('the dispatch decision', 'dispatch', 'decide', () =>
      this.deps.dispatcher.decide(
        buildDispatchInputs(
          store,
          {
            world: dispatchWorld,
            retainedIssues: retainedIssues.map((i) => i.number),
            hiddenPrs,
            tasks: r.tasks,
            agents: r.agents,
            queuedJobs: r.queuedJobs,
            plans: r.plans,
            planParts: r.planParts,
            conclusions: r.conclusions,
            deliveries: r.deliveries,
            deliverySignals: r.deliverySignals,
            shortfalls: r.shortfalls,
            appraisals: r.appraisals,
            retrospectiveOrigins: r.retrospectiveOrigins,
            recentDecisions: r.recentDecisions,
            prReviews,
            prReviewRoutes,
            featureStandings,
            remoteRuns: this.deps.remoteRuns?.() ?? [],
            modelPins: this.deps.modelPins,
            agentHeadroom: r.headroom,
            discussion: r.intake.discussion,
          },
          this.deps.watched,
        ),
      ),
    );

    this.settlePlan(cycleId, plan, world, r);
    this.runRunway(world, r, issueRuns);

    const stale = world.staleSources ?? [];
    const caveat = stale.length > 0 ? `[stale: ${stale.join(', ')}] ` : '';
    store.decisions.recordDecision({
      cycleId,
      action: { type: 'no_op', reason: 'cycle rationale' } as Action,
      outcome: 'skipped',
      detail: `[${source}] ${caveat}${plan.rationale}`,
    });

    const summary = await this.timed('executing the plan', 'dispatch', 'execute', () =>
      this.deps.executor.execute(cycleId, plan),
    );
    await runPulse('afterExecute', this.deps, {}, readWorld, this.markPass('afterExecute'));
    const report: CycleReport = {
      cycleId,
      source,
      readWorld,
      nextIntervalMs: this.intervalMs(),
      rationale: plan.rationale,
      summary,
      at: new Date().toISOString(),
    };
    this.emit('cycle:end', report);
    return report;
  }

  private async pulseAndRead(world: WorldSnapshot, readWorld: boolean): Promise<CycleReadings> {
    const { store } = this.deps;
    await runPulse('open', this.deps, {}, readWorld, this.markPass('open'));
    const tasks = store.tasks.listTasks();
    await runPulse('afterTasks', this.deps, { world, tasks }, readWorld, this.markPass('afterTasks'));
    const agents = store.agents.listAgents();
    await runPulse('afterAgents', this.deps, { tasks, agents }, readWorld, this.markPass('afterAgents'));
    const queuedJobs = store.jobs.listQueuedJobs();
    const plans = store.plans.listPlans();
    const planParts = store.plans.listAllPlanParts();
    const conclusions = store.verdicts.listIssueConclusions();
    const deliveries = store.verdicts.listDeliveries();
    const deliveryWindow = deliverySignalQuery(deliveries);
    const shortfalls = store.verdicts.listShortfalls();
    const deliverySignals = deliveryWindow
      ? store.world.listWorldEventsSince(deliveryWindow.since, deliveryWindow.refs)
      : [];
    const appraisals = store.verdicts.listAppraisals();
    await runPulse('afterVerdicts', this.deps, { world }, readWorld, this.markPass('afterVerdicts'));
    const retrospectiveOrigins = store.scratch.listRetrospectiveOrigins();
    await runPulse(
      'afterOrigins',
      this.deps,
      { world, tasks, signals: { retrospectiveOrigins, conclusions, deliveries, shortfalls, plans, planParts } },
      readWorld,
      this.markPass('afterOrigins'),
    );
    const recentDecisions = store.decisions.listDecisions(200);
    const intake = this.deps.goalIntake?.() ?? {};
    const liveAgents = store.agents.countLiveAgents();
    const headroom = this.deps.runtime.paused ? 0 : Math.max(0, this.deps.runtime.cap - liveAgents);
    return {
      tasks,
      agents,
      queuedJobs,
      plans,
      planParts,
      conclusions,
      deliveries,
      deliverySignals,
      shortfalls,
      appraisals,
      retrospectiveOrigins,
      recentDecisions,
      intake,
      liveAgents,
      headroom,
    };
  }

  private settlePlan(cycleId: string, plan: DispatchResult, world: WorldSnapshot, r: CycleReadings): void {
    const { store } = this.deps;
    this.lastPlan = plan.upcoming ? { cycleId, at: world.takenAt, items: plan.upcoming } : null;

    const working = (plan.upcoming ?? []).some((item) => item.status !== 'unapproved' && item.status !== 'superseded');
    this.busy =
      r.liveAgents > 0 ||
      r.queuedJobs.length > 0 ||
      working ||
      world.pullRequests.some((pr) => pr.ciStatus === 'pending');

    const trackedOrigins = new Set<string>((plan.upcoming ?? []).map((i) => i.origin));
    for (const t of r.tasks) if (isActiveTask(t) && t.originRef) trackedOrigins.add(t.originRef);
    store.priority.reconcilePriorityOverrides([...trackedOrigins], this.deps.upNextOverrideTtlMs);
    store.profileOverrides.reconcileProfileOverrides([...trackedOrigins], this.deps.upNextOverrideTtlMs);
  }

  private runRunway(world: WorldSnapshot, r: CycleReadings, issueRuns: IssueRun[]): void {
    if (!this.deps.runway || !this.deps.issuePickup) return;
    this.deps.runway.run({
      issues: world.issues,
      pickup: {
        policy: this.deps.issuePickup,
        cooldown: DEFAULT_COOLDOWN,
        now: world.takenAt,
        tasks: r.tasks,
        recentDecisions: r.recentDecisions,
        openPrs: world.pullRequests,
        plans: r.plans,
        planParts: r.planParts,
        deliveries: r.deliveries,
        deliverySignals: r.deliverySignals,
        appraisals: r.appraisals,
        investigations: investigationStandings(
          world.issues,
          this.deps.store.investigations.list(),
          this.deps.issuePickup,
        ),
        goalBlocks: blockedGoals(this.deps.store.escalations.listOpenEscalations()),
        runs: issueRuns,
        headroom: r.headroom,
        paused: this.deps.runtime.paused,
      },
      cap: this.deps.runtime.cap,
    });
  }

  private recordWorldChanges(store: HarnessDeps['store'], world: WorldSnapshot, prev: WorldSnapshot | null): void {
    if (world.staleSources && world.staleSources.length > 0) return;
    const changes = prev ? diffWorlds(prev, world) : [];
    const events = changes.length ? store.world.recordWorldEvents(changes) : [];
    if (events.length) this.emit('world:events', { events });
    recordWorldSendBacks(store, world, events, this.deps.errors);
    recordCheckVerdicts(store, world, this.deps.errors);
    this.prevWorld = world;
    store.world.setWorldBaseline(world);
    store.prArchive.archiveClosedPrs(world.closedPullRequests ?? []);
  }

  override emit<K extends keyof HarnessEvents>(event: K, ...args: HarnessEvents[K]): boolean {
    return super.emit(event, ...args);
  }
  override on<K extends keyof HarnessEvents>(event: K, listener: (...args: HarnessEvents[K]) => void): this {
    return super.on(event, listener as (...args: unknown[]) => void);
  }
}

function isoInstant(at: string): string {
  const ms = Date.parse(at);
  return Number.isNaN(ms) ? at : new Date(ms).toISOString();
}
