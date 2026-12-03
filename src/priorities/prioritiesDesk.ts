import { randomUUID } from 'node:crypto';
import type { QueueItem } from '../dispatcher/dispatcher.js';
import type { ErrorRecorder } from '../errorLog.js';
import type { Store } from '../store/store.js';
import type { TurnOutcome } from '../supervisor/brain.js';
import type { SupervisorFeed } from '../supervisor/feed.js';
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

export class PrioritiesDesk {
  private running: Promise<void> | null = null;
  private pausedUntil: number | null = null;
  private budgetHeld = false;
  private stopped = false;

  constructor(private readonly d: PrioritiesDeskDeps) {}

  start(): void {
    this.d.store.rankings.failRunning('LubbDubb restarted while the ranking turn ran.');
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
    if (this.stopped || !this.d.store.open || this.running !== null || !this.d.policy().enabled) return;
    try {
      this.maybeWake();
    } catch (err) {
      this.d.errors.record({
        source: 'cycle',
        message: `Deciding whether to rank the queue failed: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
    }
  }

  private maybeWake(): void {
    const now = (this.d.now ?? (() => new Date()))();
    if (this.pausedUntil !== null && now.getTime() < this.pausedUntil) return;
    this.pausedUntil = null;
    const items = this.d.upcoming();
    if (items === null || !items.some((item) => item.status === 'waiting')) return;
    const queue = rankable(items);
    const why = this.whyWake(queue, now);
    if (why === null) return;
    const { store, feed } = this.d;
    if (
      store.rankings.countStartedSince(new Date(now.getTime() - HOUR_MS).toISOString()) >= this.d.policy().wakesPerHour
    ) {
      if (!this.budgetHeld)
        feed.append({
          goal: null,
          wakeId: null,
          kind: 'refused',
          text: `Priorities: the queue was not re-ranked, because ${this.d.policy().wakesPerHour} ranking turns already ran this hour.`,
        });
      this.budgetHeld = true;
      return;
    }
    this.budgetHeld = false;
    this.wake(queue, items, why);
  }

  private whyWake(queue: readonly QueueItem[], now: Date): string | null {
    const current = this.d.store.rankings.currentRanking();
    if (current === null) return 'there is no order yet';
    const placed = new Set(current.entries.map((e) => e.origin));
    const unplaced = queue.filter((item) => !placed.has(item.origin)).length;
    if (unplaced > 0) return `${unplaced} item(s) in the queue are not in your last order`;
    const refreshMs = this.d.policy().refreshMinutes * 60_000;
    if (now.getTime() - Date.parse(current.startedAt) >= refreshMs)
      return `your last order is more than ${this.d.policy().refreshMinutes} minutes old`;
    return null;
  }

  private wake(queue: readonly QueueItem[], items: readonly QueueItem[], why: string): void {
    const { store, feed } = this.d;
    const id = (this.d.newId ?? randomUUID)();
    const slots = this.d.slots();
    const issues = new Map((store.world.getWorldBaseline()?.issues ?? []).map((i) => [i.number, i.title]));
    const message = renderQueueMessage({
      waiting: queue,
      running: items.filter((item) => item.status === 'dispatching'),
      issueTitle: (n) => issues.get(n) ?? null,
      overrideRank: new Map(store.priority.listPriorityOverrides().map((o) => [o.origin, o.rank])),
      freeSlots: slots.free,
      cap: slots.cap,
      last: store.rankings.currentRanking(),
      why,
    });
    store.rankings.startRanking(id, queue.length);
    feed.append({
      goal: null,
      wakeId: id,
      kind: 'woke',
      text: `Priorities: ranking ${queue.length} waiting item(s), because ${why}.`,
    });
    const shown = new Set(queue.map((item) => item.origin));
    this.running = this.d.brain
      .rank({ rankingId: id, message })
      .catch((err: unknown): TurnOutcome => ({ kind: 'failed', why: (err as Error).message, usage: null }))
      .then((outcome) => this.settle(id, outcome, shown))
      .finally(() => {
        this.running = null;
      });
  }

  private settle(id: string, outcome: TurnOutcome, shown: ReadonlySet<string>): void {
    if (this.stopped || !this.d.store.open) return;
    try {
      this.record(id, outcome, shown);
    } catch (err) {
      this.d.errors.record({
        source: 'cycle',
        message: `Recording the priorities ranking failed: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
    }
  }

  private record(id: string, outcome: TurnOutcome, shown: ReadonlySet<string>): void {
    const { store, feed } = this.d;
    const costUsd = outcome.usage?.costUsd ?? null;
    if (outcome.kind === 'limited') {
      const reset = outcome.resetsAt === null ? NaN : Date.parse(outcome.resetsAt);
      this.pausedUntil = Number.isNaN(reset) ? Date.now() + HOUR_MS : reset;
      const why = `hit a usage limit; ranking pauses until ${new Date(this.pausedUntil).toISOString()}`;
      store.rankings.endRanking(id, { status: 'limited', summary: why, costUsd });
      feed.append({ goal: null, wakeId: id, kind: 'error', text: `Priorities: the ranking turn ${why}.` });
      return;
    }
    if (outcome.kind === 'failed') {
      store.rankings.endRanking(id, { status: 'failed', summary: outcome.why, costUsd });
      feed.append({
        goal: null,
        wakeId: id,
        kind: 'error',
        text: `Priorities: the ranking turn failed: ${outcome.why}`,
      });
      return;
    }
    const parsed = parseRanking(outcome.text ?? '', shown);
    if (!parsed.ok) {
      store.rankings.endRanking(id, { status: 'failed', summary: parsed.why, costUsd });
      feed.append({ goal: null, wakeId: id, kind: 'error', text: `Priorities: no order was kept: ${parsed.why}.` });
      return;
    }
    store.rankings.endRanking(id, { status: 'ok', summary: parsed.summary, costUsd, entries: parsed.entries });
    const dropped = parsed.dropped.length > 0 ? ` (${parsed.dropped.length} entry(s) dropped)` : '';
    feed.append({
      goal: null,
      wakeId: id,
      kind: 'decided',
      text: `Priorities: ordered ${parsed.entries.length} item(s)${dropped}. ${parsed.summary}`,
    });
    this.d.requestCycle();
  }
}
