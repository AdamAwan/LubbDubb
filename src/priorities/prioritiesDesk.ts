import { randomUUID } from 'node:crypto';
import type { TurnOutcome } from '../agents/headlessTurn.js';
import type { QueueItem } from '../dispatcher/dispatcher.js';
import type { ErrorRecorder } from '../errorLog.js';
import type { Store } from '../store/store.js';
import type { SupervisorFeed } from '../supervisor/feed.js';
import type { FeedKind, PriorityRanking, RankingStatus } from '../types.js';
import type { PrioritiesBrain } from './brain.js';
import { parseRanking } from './answer.js';
import { rankable, renderQueueMessage } from './message.js';
import type { PrioritiesPolicy } from './policy.js';

// → docs/spec/14-priorities.md#when-it-wakes

const HOUR_MS = 60 * 60_000;

interface PrioritiesDeskDeps {
  store: Store;
  feed: SupervisorFeed;
  errors: ErrorRecorder;
  brain: PrioritiesBrain;
  policy: () => PrioritiesPolicy;
  upcoming: () => readonly QueueItem[] | null;
  slots: () => { cap: number; free: number };
  requestCycle: () => void;
  now?: () => Date;
  newId?: () => string;
}

interface Queue {
  waiting: QueueItem[];
  running: QueueItem[];
}

export class PrioritiesDesk {
  private running: Promise<void> | null = null;
  private pausedUntil = 0;
  private budgetHeld = false;
  private signalsRanked: string | null = null;
  private fetchedShown: string | null = null;
  private stopped = false;

  constructor(private readonly d: PrioritiesDeskDeps) {}

  start(): void {
    this.d.store.rankings.failRunning('LubbDubb restarted while the ranking turn ran.');
    this.signalsRanked = this.operatorSignals();
  }

  stop(): void {
    this.stopped = true;
    this.d.brain.stop?.();
  }

  /** @public awaited by tests: resolves once no ranking turn is running. */
  async settled(): Promise<void> {
    while (this.running !== null) await this.running;
  }

  run(): void {
    if (this.running !== null || !this.d.policy().enabled) return;
    this.guarded('Deciding whether to rank the queue', () => this.maybeWake());
  }

  private get now(): Date {
    return (this.d.now ?? (() => new Date()))();
  }

  private guarded(what: string, fn: () => void): void {
    if (this.stopped || !this.d.store.open) return;
    try {
      fn();
    } catch (err) {
      this.d.errors.record({
        source: 'cycle',
        message: `${what} failed: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
    }
  }

  private post(kind: FeedKind, wakeId: string | null, text: string): void {
    this.d.feed.append({ goal: null, wakeId, kind, text: `Priorities: ${text}` });
  }

  private maybeWake(): void {
    const now = this.now;
    if (now.getTime() < this.pausedUntil) return;
    const items = this.d.upcoming();
    if (items === null || !items.some((item) => item.status === 'waiting')) return;
    const queue = { waiting: rankable(items), running: items.filter((item) => item.status === 'dispatching') };
    const current = this.d.store.rankings.currentRanking();
    const why = this.whyWake(queue.waiting, current, now);
    if (why === null) return;
    const { wakesPerHour } = this.d.policy();
    if (this.d.store.rankings.countStartedSince(new Date(now.getTime() - HOUR_MS).toISOString()) >= wakesPerHour) {
      if (!this.budgetHeld)
        this.post('refused', null, `the queue was not re-ranked, because ${wakesPerHour} turns already ran this hour.`);
      this.budgetHeld = true;
      return;
    }
    this.budgetHeld = false;
    this.wake(queue, current, why);
  }

  private whyWake(waiting: readonly QueueItem[], current: PriorityRanking | null, now: Date): string | null {
    if (current === null) return 'there is no order yet';
    const placed = new Set(current.entries.map((e) => e.origin));
    const unplaced = waiting.filter((item) => item.status === 'waiting' && !placed.has(item.origin)).length;
    if (unplaced > 0) return `${unplaced} ready item(s) are not in your last order`;
    if (this.operatorSignals() !== this.signalsRanked)
      return 'the operator changed their priority flags or Up next order';
    const written = this.d.store.signals.lastFetchedAt();
    if (written !== null && written !== this.fetchedShown && Date.parse(written) > Date.parse(current.startedAt))
      return 'project signals were refreshed since your last order';
    const { refreshMinutes } = this.d.policy();
    if (now.getTime() - Date.parse(current.startedAt) >= refreshMinutes * 60_000)
      return `your last order is more than ${refreshMinutes} minutes old`;
    return null;
  }

  private operatorSignals(): string {
    const { priority } = this.d.store;
    return JSON.stringify([
      priority.listGoalPriorities().map((g) => g.originRef),
      priority.listPriorityOverrides().map((o) => o.origin),
    ]);
  }

  private wake(queue: Queue, last: PriorityRanking | null, why: string): void {
    const { store } = this.d;
    this.signalsRanked = this.operatorSignals();
    this.fetchedShown = this.d.store.signals.lastFetchedAt();
    const id = (this.d.newId ?? randomUUID)();
    const slots = this.d.slots();
    const issues = new Map((store.world.getWorldBaseline()?.issues ?? []).map((i) => [i.number, i.title]));
    const message = renderQueueMessage({
      ...queue,
      issueTitle: (n) => issues.get(n) ?? null,
      overrideRank: new Map(store.priority.listPriorityOverrides().map((o) => [o.origin, o.rank])),
      freeSlots: slots.free,
      cap: slots.cap,
      last,
      why,
      signals: store.signals.listSignals(),
      now: this.now,
    });
    store.rankings.startRanking(id, queue.waiting.length);
    this.post('woke', id, `ranking ${queue.waiting.length} waiting item(s), because ${why}.`);
    const shown = new Set(queue.waiting.map((item) => item.origin));
    this.running = Promise.resolve()
      .then(() => this.d.brain.rank({ rankingId: id, message }))
      .catch((err: unknown): TurnOutcome => ({ kind: 'failed', why: (err as Error).message, usage: null }))
      .then((outcome) => this.guarded('Recording the priorities ranking', () => this.record(id, outcome, shown)))
      .finally(() => {
        this.running = null;
      });
  }

  private record(id: string, outcome: TurnOutcome, shown: ReadonlySet<string>): void {
    const costUsd = outcome.usage?.costUsd ?? null;
    const fail = (status: Exclude<RankingStatus, 'running' | 'ok'>, summary: string, text: string): void => {
      this.d.store.rankings.endRanking(id, { status, summary, costUsd });
      this.post('error', id, text);
    };
    if (outcome.kind === 'limited') {
      const reset = outcome.resetsAt === null ? NaN : Date.parse(outcome.resetsAt);
      this.pausedUntil = Math.max(this.pausedUntil, Number.isFinite(reset) ? reset : this.now.getTime() + HOUR_MS);
      const why = `hit a usage limit; ranking pauses until ${new Date(this.pausedUntil).toISOString()}`;
      fail('limited', why, `the ranking turn ${why}.`);
      return;
    }
    if (outcome.kind === 'failed') {
      fail('failed', outcome.why, `the ranking turn failed: ${outcome.why}`);
      return;
    }
    const parsed = parseRanking(outcome.text ?? '', shown);
    if (!parsed.ok) {
      fail('failed', parsed.why, `no order was kept: ${parsed.why}.`);
      return;
    }
    this.d.store.rankings.endRanking(id, { status: 'ok', summary: parsed.summary, costUsd, entries: parsed.entries });
    const dropped = parsed.dropped.length > 0 ? ` (${parsed.dropped.length} entry(s) dropped)` : '';
    this.post('decided', id, `ordered ${parsed.entries.length} item(s)${dropped}. ${parsed.summary}`);
    this.d.requestCycle();
  }
}
