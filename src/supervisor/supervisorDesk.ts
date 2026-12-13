import { isEnvironment } from './environment.js';
import { renderEnvironmentWakeMessage } from './environmentTools.js';
import { randomUUID } from 'node:crypto';
import type { ErrorRecorder } from '../errorLog.js';
import type { Supervisor, SupervisorEvent, WorldSnapshot } from '../types.js';
import type { SupervisorBrain, TurnOutcome } from './brain.js';
import type { SlotReading } from '../worktree/slots.js';
import type { SupervisorDeps } from './deps.js';
import { isFleet, isReserved, renderFleetWakeMessage, supervisorName, supervisorOn } from './fleet.js';
import { supervisorKind, toolsFor } from './tools.js';
import { readsWakeLines } from '../sources/wake.js';
import { goalBrief } from './goalBrief.js';
import { eventsInBrief, renderWakeMessage } from './wakeMessage.js';
import { openCards, refusedAsks } from './wakeCards.js';
import { gapLabelsText, labelsText } from '../insights/labels.js';
import { labelDepsOf } from './labelling.js';
import { declinesToLabel } from './declines.js';
import { retireIfDone, retireModuleIfEmpty } from './retire.js';
import { featureContextFor, isFeature, liveGoalsOf } from './feature/features.js';
import { renderFeatureWakeMessage } from './feature/featureWake.js';
import { isModuleKey } from './module/moduleKey.js';
import { moduleCountLines } from '../insights/moduleCounts.js';
import { fleetLookLines } from '../insights/fleetLook.js';
import { lookEvent, upstreamLines } from './fleetLook.js';
import { readFleetCounts, readModuleCounts } from '../insights/readInsights.js';
import { liveFeaturesOf, moduleContextFor, moduleFor, readModuleDoc } from './module/modules.js';
import { renderModuleWakeMessage } from './module/moduleWake.js';
import { forwardUnhandled } from './module/questions.js';
import { passOnUnreviewed, reviewLines } from './feature/featureReviews.js';
import { sourcesFor, type SupervisorKind } from '../sources/sources.js';
import { catchStranded, unsignedPlanId } from './stranded.js';
import { isIssueGoal, UnseenGoals, type ListedIssues } from './unseenGoals.js';

// → docs/spec/supervisor.md#the-wake

const DEBOUNCE_MS = 2_000;
const HOUR_MS = 60 * 60_000;
const UNKNOWN_RESET_PAUSE_MS = HOUR_MS;
const FAILURES_BEFORE_CARD = 3;
const RETRY_BASE_MS = 30_000;
const RETRY_CAP_MS = 5 * 60_000;
const UNLABELLED_SHOWN = 10;

interface DeskDeps {
  deps: SupervisorDeps;
  brain: SupervisorBrain;
  errors: ErrorRecorder;
  newId?: () => string;
}

interface Wake {
  goal: number;
  wakeId: string;
  sessionId: string;
  resume: boolean;
  renewed: boolean;
  events: SupervisorEvent[];
  picksBefore: Set<number>;
  again: boolean;
  slots: SlotReading | null;
}

export class SupervisorDesk {
  private readonly waking = new Set<number>();
  private readonly inflight = new Set<Promise<void>>();
  private readonly budgetHeld = new Set<number>();
  private readonly retryAt = new Map<number, number>();
  private fleetHeld = false;
  private pausedUntil: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;

  private readonly unseen: UnseenGoals;

  constructor(private readonly d: DeskDeps) {
    this.unseen = new UnseenGoals(d.deps);
  }

  private get on(): boolean {
    return !this.stopped && this.d.deps.store.open;
  }

  start(): void {
    this.recover();
    this.d.deps.events.on('enqueued', () => this.schedule());
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.d.brain.stop?.();
  }

  schedule(): void {
    if (!this.on || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.run();
    }, DEBOUNCE_MS);
    this.timer.unref();
  }

  run(): void {
    if (!this.on) return;
    try {
      const world = this.d.deps.store.world.getWorldBaseline();
      this.retireClosed(world);
      if (this.paused()) return;
      const listed =
        world === null
          ? null
          : { takenAt: Date.parse(world.takenAt), issues: new Set(world.issues.map((i) => i.number)) };
      for (const goal of this.d.deps.store.supervisor.goalsWithUndeliveredEvents()) {
        if (this.waking.size >= this.d.deps.config.supervisor.maxWakes) return;
        if (this.fleetSpent()) return;
        this.tryWake(goal, listed);
      }
    } catch (err) {
      this.record('The supervisor desk could not start its wakes.', err);
    }
  }

  async settled(): Promise<void> {
    while (this.inflight.size > 0) await Promise.all([...this.inflight]);
  }

  private recover(): void {
    const store = this.d.deps.store.supervisor;
    for (const s of store.list()) if (s.status === 'waking') store.setStatus(s.goal, 'idle');
    store.releaseAllClaims();
  }

  private paused(): boolean {
    if (this.pausedUntil === null) return false;
    if (this.d.deps.now().getTime() < this.pausedUntil) return true;
    this.pausedUntil = null;
    return false;
  }

  private retireClosed(world: WorldSnapshot | null): void {
    const live = this.d.deps.store.supervisor
      .list()
      .filter((s) => s.status === 'idle' && !isReserved(s.goal) && !this.waking.has(s.goal));
    for (const s of live) if (isModuleKey(s.goal)) retireModuleIfEmpty(this.d.deps, s.goal);
    const goals = live.filter((s) => !isModuleKey(s.goal));
    if (goals.length === 0 || world === null) return;
    for (const s of goals) retireIfDone(this.d.deps, world, s.goal);
  }

  private tryWake(goal: number, listed: ListedIssues | null): void {
    const { store, now } = this.d.deps;
    const supervisor = store.supervisor.get(goal);
    if (!supervisor || supervisor.status !== 'idle' || this.waking.has(goal)) return;
    if (!supervisorOn(this.d.deps, goal)) return;
    if (now().getTime() < (this.retryAt.get(goal) ?? 0)) return;
    if (this.unseen.holds(goal, supervisor.createdAt, listed)) return;
    const since = new Date(now().getTime() - HOUR_MS).toISOString();
    if (store.supervisor.countWakesSince(goal, since) >= this.perHour(goal)) {
      this.holdForBudget(goal);
      return;
    }
    const wake = this.begin(supervisor);
    if (wake === null) return;
    const running = this.turn(wake).finally(() => {
      this.waking.delete(goal);
      this.inflight.delete(running);
      if (wake.again) this.run();
    });
    this.inflight.add(running);
  }

  private perHour(goal: number): number {
    const { supervisor } = this.d.deps.config;
    if (isModuleKey(goal)) return supervisor.moduleWakesPerHour;
    return isFeature(this.d.deps, goal) ? supervisor.featureWakesPerHour : supervisor.wakesPerHour;
  }

  private fleetSpent(): boolean {
    const { store, config, now, feed } = this.d.deps;
    const perHour = config.supervisor.fleetWakesPerHour;
    const since = new Date(now().getTime() - HOUR_MS).toISOString();
    if (store.supervisor.countWakesSince(null, since) < perHour) {
      this.fleetHeld = false;
      return false;
    }
    if (!this.fleetHeld)
      feed.append({
        goal: null,
        wakeId: null,
        kind: 'refused',
        text: `wakes held: the fleet has had its ${perHour} supervisor wakes this hour; every goal's events wait in the queue`,
      });
    this.fleetHeld = true;
    return true;
  }

  private holdForBudget(goal: number): void {
    if (this.budgetHeld.has(goal)) return;
    this.budgetHeld.add(goal);
    const perHour = this.perHour(goal);
    this.d.deps.feed.append({
      goal,
      wakeId: null,
      kind: 'refused',
      text: `wake held: ${supervisorName(goal)} has had its ${perHour} wakes this hour; its events wait in the queue`,
    });
  }

  private begin(supervisor: Supervisor): Wake | null {
    const { store, config } = this.d.deps;
    const goal = supervisor.goal;
    const newId = this.d.newId ?? randomUUID;
    const wakeId = newId();
    const fresh =
      supervisor.sessionId === null ||
      supervisor.sessionTurns === 0 ||
      supervisor.sessionTurns >= config.supervisor.turnsPerSession;
    const sessionId = fresh ? newId() : supervisor.sessionId!;
    store.supervisor.setStatus(goal, 'waking');
    const events = store.supervisor.claimEvents(goal, wakeId);
    if (events.length === 0) {
      store.supervisor.setStatus(goal, 'idle');
      return null;
    }
    let picksBefore: Set<number>;
    try {
      store.supervisor.startWake(goal, wakeId, sessionId);
      if (fresh) store.supervisor.setSession(goal, sessionId);
      this.budgetHeld.delete(goal);
      this.d.deps.feed.append({ goal, wakeId, kind: 'woke', text: eventsInBrief(events) });
      picksBefore = new Set(store.supervisor.pendingPicks(goal).map((p) => p.id));
    } catch (err) {
      this.record(`The wake of the supervisor for ${supervisorName(goal)} could not be started.`, err);
      this.abandon(goal, wakeId);
      return null;
    }
    this.waking.add(goal);
    return {
      goal,
      wakeId,
      sessionId,
      resume: !fresh,
      renewed: fresh && supervisor.turns > 0,
      events,
      picksBefore,
      again: false,
      slots: null,
    };
  }

  private async turn(wake: Wake): Promise<void> {
    let outcome: TurnOutcome;
    if (this.wantsSlots(wake.goal)) {
      wake.slots = await this.slotReading();
      if (!this.d.deps.store.open) return;
    }
    try {
      outcome = await this.d.brain.runTurn({
        goal: wake.goal,
        wakeId: wake.wakeId,
        message: this.message(wake),
        sessionId: wake.sessionId,
        resume: wake.resume,
        tools: toolsFor(this.d.deps, { goal: wake.goal, wakeId: wake.wakeId }),
      });
    } catch (err) {
      outcome = { kind: 'failed', why: err instanceof Error ? err.message : String(err), usage: null };
    }
    if (!this.d.deps.store.open) return;
    try {
      this.finish(wake, outcome);
    } catch (err) {
      this.record(`The wake of the supervisor for ${supervisorName(wake.goal)} could not be closed.`, err);
      this.abandon(wake.goal, wake.wakeId);
    }
  }

  private wantsSlots(goal: number): boolean {
    if (!isIssueGoal(this.d.deps, goal)) return false;
    const { menu, store } = this.d.deps;
    return menu.menuFor(goal).length > 0 || store.supervisor.pendingPicks(goal).length > 0;
  }

  private async slotReading(): Promise<SlotReading | null> {
    try {
      return await this.d.deps.slots();
    } catch (err) {
      this.record('The worktree slots could not be read for a supervisor’s wake.', err);
      return null;
    }
  }

  private message(wake: Wake): string {
    const { reads, config } = this.d.deps;
    const kind = supervisorKind(this.d.deps, wake.goal);
    if (kind === 'fleet' || kind === 'environment') return this.ownMessage(wake);
    const lines = readsWakeLines({
      scripts: reads.scripts(),
      environments: config.environments,
      readsNow: kind === 'feature' || kind === 'module',
      standing: this.d.deps.store.reads.activeStanding(wake.goal).map((read) => ({
        read,
        last: read.lastRunId === null ? null : this.d.deps.store.reads.getRun(read.lastRunId),
      })),
    });
    return [this.ownMessage(wake), ...lines].join('\n');
  }

  private ownMessage(wake: Wake): string {
    const { store, menu } = this.d.deps;
    const supervisor = store.supervisor.get(wake.goal);
    if (isFleet(wake.goal))
      return renderFleetWakeMessage({
        events: wake.events,
        cards: openCards(this.d.deps, wake.goal),
        timers: store.supervisor.pendingTimers(wake.goal),
        notes: supervisor?.notes ?? '',
        renewed: wake.renewed,
        look: this.fleetLookLines(wake),
      });
    if (isEnvironment(wake.goal))
      return renderEnvironmentWakeMessage({
        events: wake.events,
        cards: openCards(this.d.deps, wake.goal),
        timers: store.supervisor.pendingTimers(wake.goal),
        notes: supervisor?.notes ?? '',
        renewed: wake.renewed,
      });
    if (isModuleKey(wake.goal)) return this.moduleMessage(wake, supervisor?.notes ?? '');
    if (isFeature(this.d.deps, wake.goal)) return this.featureMessage(wake, supervisor?.notes ?? '');
    return renderWakeMessage({
      goal: wake.goal,
      feature: featureContextFor(this.d.deps, wake.goal),
      questions: store.features.openQuestionsOfGoal(wake.goal),
      passedUp: store.modules.openQuestionsAsking(wake.goal),
      brief: goalBrief(store, wake.goal),
      events: wake.events,
      menu: menu.menuFor(wake.goal),
      picks: store.supervisor.pendingPicks(wake.goal),
      signoff: unsignedPlanId(this.d.deps, wake.goal),
      cards: openCards(this.d.deps, wake.goal),
      refusedAsks: refusedAsks(this.d.deps, wake.goal, wake.wakeId),
      slots: wake.slots,
      timers: store.supervisor.pendingTimers(wake.goal),
      notes: supervisor?.notes ?? '',
      renewed: wake.renewed,
      resumed: wake.resume,
      unlabelled: {
        sendBacks: store.sendBacks
          .listForGoal(wake.goal)
          .filter((s) => store.labels.useOf('send_back', `send_back:${s.id}`) === null)
          .slice(-UNLABELLED_SHOWN),
        labels: labelsText(labelDepsOf(this.d.deps), 'send_back'),
      },
      declines: {
        declines: declinesToLabel(store, wake.goal, this.d.deps.now().getTime()),
        labels: gapLabelsText(labelDepsOf(this.d.deps), true),
      },
    });
  }

  private featureMessage(wake: Wake, notes: string): string {
    const { store } = this.d.deps;
    const issues = store.world.getWorldBaseline()?.issues ?? [];
    const issue = (n: number) => issues.find((i) => i.number === n) ?? null;
    return renderFeatureWakeMessage({
      feature: wake.goal,
      issue: issue(wake.goal),
      goals: liveGoalsOf(this.d.deps, wake.goal).map((goal) => ({
        goal,
        title: issue(goal)?.title ?? null,
        state: issue(goal)?.state ?? null,
      })),
      questions: store.features.openQuestions(wake.goal),
      events: wake.events,
      cards: openCards(this.d.deps, wake.goal),
      timers: store.supervisor.pendingTimers(wake.goal),
      notes,
      renewed: wake.renewed,
      sources: this.sharedSources('feature'),
      module: moduleContextFor(this.d.deps, wake.goal),
      reviews: reviewLines(this.d.deps, wake.goal),
    });
  }

  private moduleMessage(wake: Wake, notes: string): string {
    const { store, config } = this.d.deps;
    const module = moduleFor(this.d.deps, wake.goal);
    const issues = store.world.getWorldBaseline()?.issues ?? [];
    const name = module?.name ?? `module ${-wake.goal}`;
    const doc = module?.doc ?? '';
    return renderModuleWakeMessage({
      name,
      doc,
      document: module === null ? { kind: 'missing' } : readModuleDoc(config.repoRoot, doc),
      features: liveFeaturesOf(this.d.deps, wake.goal).map((feature) => ({
        feature,
        title: issues.find((i) => i.number === feature)?.title ?? null,
        notes: store.supervisor.get(feature)?.notes ?? '',
      })),
      questions: store.modules.openQuestions(-wake.goal),
      events: wake.events,
      cards: openCards(this.d.deps, wake.goal),
      timers: store.supervisor.pendingTimers(wake.goal),
      notes,
      renewed: wake.renewed,
      sources: this.sharedSources('module'),
      counts:
        module !== null && wake.events.some((e) => e.kind === 'timer' && e.payload.weekly === true)
          ? moduleCountLines(readModuleCounts(store, config, this.d.deps.now().getTime(), module.name))
          : null,
    });
  }

  private fleetLookLines(wake: Wake): string[] | null {
    const look = lookEvent(wake.events);
    if (look === null) return null;
    const { store, config } = this.d.deps;
    return [
      ...fleetLookLines(readFleetCounts(store, config, this.d.deps.now().getTime()), this.d.deps.skills.list()),
      ...upstreamLines(look),
    ];
  }

  private sharedSources(kind: SupervisorKind): { tools: readonly string[]; skill: string } | null {
    const { config } = this.d.deps;
    const sources = sourcesFor(kind, config.sources, config.repoRoot);
    return sources === null ? null : { tools: sources.tools, skill: config.signals.skill };
  }

  private finish(wake: Wake, outcome: TurnOutcome): void {
    const store = this.d.deps.store.supervisor;
    store.endWake(
      wake.wakeId,
      outcome.kind === 'failed' && outcome.unlaunched === true ? 'unlaunched' : outcome.kind,
      outcome.usage,
    );
    if (outcome.kind !== 'failed') this.retryAt.delete(wake.goal);
    if (outcome.kind === 'ok') this.succeeded(wake);
    else if (outcome.kind === 'limited') this.limited(wake, outcome.resetsAt);
    else this.failed(wake, outcome.why);
  }

  private succeeded(wake: Wake): void {
    const { store, feed } = this.d.deps;
    const goal = wake.goal;
    store.supervisor.acknowledgeEvents(wake.wakeId);
    if (isFeature(this.d.deps, goal) || isModuleKey(goal)) forwardUnhandled(this.d.deps, wake.events);
    if (isFeature(this.d.deps, goal)) passOnUnreviewed(this.d.deps, wake.events);
    store.supervisor.recordWakeSuccess(goal);
    this.recovered(goal);
    store.supervisor.bumpTurns(goal);
    store.supervisor.setStatus(goal, 'idle');
    if (isIssueGoal(this.d.deps, goal)) catchStranded(this.d.deps, goal, wake.wakeId, wake.events);
    const next = store.supervisor.pendingTimers(goal)[0];
    feed.append({
      goal,
      wakeId: wake.wakeId,
      kind: 'slept',
      text: next ? `next look at ${next.dueAt}: ${briefNote(next.note)}` : 'no timer set; the next event wakes it',
    });
    if (store.supervisor.pendingPicks(goal).some((p) => !wake.picksBefore.has(p.id))) this.d.deps.triggerCycle();
    wake.again = store.supervisor.goalsWithUndeliveredEvents().length > 0;
  }

  private recovered(goal: number): void {
    const at = this.d.deps.now().toISOString();
    for (const card of openCards(this.d.deps, goal).filter((c) => c.kind === 'not_waking'))
      this.d.deps.escalations.settleResolved(card.id, `Its wakes recovered: a wake succeeded at ${at}.`);
  }

  private limited(wake: Wake, resetsAt: string | null): void {
    const { store, feed, now } = this.d.deps;
    store.supervisor.releaseEvents(wake.wakeId);
    store.supervisor.setStatus(wake.goal, 'idle');
    const reset = resetsAt === null ? null : Date.parse(resetsAt);
    const until = reset !== null && Number.isFinite(reset) ? reset : now().getTime() + UNKNOWN_RESET_PAUSE_MS;
    const already = this.pausedUntil !== null && this.pausedUntil >= until;
    this.pausedUntil = Math.max(this.pausedUntil ?? 0, until);
    if (already) return;
    feed.append({
      goal: wake.goal,
      wakeId: wake.wakeId,
      kind: 'error',
      text: `usage limit reached: every supervisor's wakes are paused until ${new Date(this.pausedUntil).toISOString()}`,
    });
  }

  private abandon(goal: number, wakeId: string): void {
    try {
      this.d.deps.store.supervisor.releaseEvents(wakeId);
      this.d.deps.store.supervisor.setStatus(goal, 'idle');
    } catch (err) {
      this.record(`The claim of the supervisor for ${supervisorName(goal)} could not be released.`, err);
    }
  }

  private failed(wake: Wake, why: string): void {
    const { store, feed } = this.d.deps;
    const goal = wake.goal;
    store.supervisor.releaseEvents(wake.wakeId);
    store.supervisor.setStatus(goal, 'idle');
    if (wake.resume) store.supervisor.setSession(goal, null);
    const inARow = store.supervisor.recordWakeFailure(goal);
    const delay = Math.min(RETRY_BASE_MS * 2 ** (inARow - 1), RETRY_CAP_MS);
    this.retryAt.set(goal, this.d.deps.now().getTime() + delay);
    feed.append({ goal, wakeId: wake.wakeId, kind: 'error', text: `the wake failed: ${why}` });
    if (inARow === FAILURES_BEFORE_CARD) {
      this.d.deps.escalations.create({
        type: 'answer_question',
        prompt: `The supervisor for ${supervisorName(goal)} is not waking`,
        context: {
          supervisor: { goal, kind: 'not_waking' },
          detail: `Its last ${FAILURES_BEFORE_CARD} wakes failed. The last said: ${why}`,
        },
      });
    }
  }

  private record(message: string, err: unknown): void {
    this.d.errors.record({
      source: 'runtime',
      message,
      detail: err instanceof Error ? (err.stack ?? err.message) : String(err),
    });
  }
}

function briefNote(note: string): string {
  const line = note.replace(/\s+/g, ' ').trim();
  return line.length > 80 ? `${line.slice(0, 79)}…` : line;
}
