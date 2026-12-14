import { randomUUID } from 'node:crypto';
import { isIssueKey } from '../supervisor/fleet.js';
import type { TurnOutcome } from '../agents/headlessTurn.js';
import type { QueueItem } from '../dispatcher/dispatcher.js';
import type { ErrorRecorder } from '../errorLog.js';
import type { Store } from '../store/store.js';
import type { SupervisorFeed } from '../supervisor/feed.js';
import { LOGIN_HELD_WHY, type LoginPort } from '../supervisor/loginGate.js';
import type { FeedKind, StandupCause } from '../types.js';
import { parseStandup } from './answer.js';
import type { StandupBrain } from './brain.js';
import { renderStandupMessage, STANDUP_FEED_KINDS } from './message.js';
import { standupMinuteOfDay, type StandupPolicy } from './policy.js';

// → docs/spec/standup.md#when-it-is-written

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const MAX_SPAN_MS = 7 * DAY_MS;
const FEED_ROWS = 2_000;

interface StandupDeskDeps {
  store: Store;
  feed: SupervisorFeed;
  errors: ErrorRecorder;
  brain: StandupBrain;
  policy: () => StandupPolicy;
  upcoming: () => readonly QueueItem[] | null;
  /** Holds the turn while the Claude login is refused. → docs/spec/supervisor.md#a-login-that-has-expired */
  login: LoginPort;
  now?: () => Date;
  newId?: () => string;
}

export type StandupStart = { ok: true; id: string } | { ok: false; why: string };

export class StandupDesk {
  private running: Promise<void> | null = null;
  private pausedUntil = 0;
  private stopped = false;
  /** The local day, as its due time's ISO string, already written or found written. */
  private handledDue: string | null = null;

  constructor(private readonly d: StandupDeskDeps) {}

  start(): void {
    this.d.store.standups.failRunning('LubbDubb restarted while the standup turn ran.');
  }

  stop(): void {
    this.stopped = true;
    this.d.brain.stop?.();
  }

  /** @public awaited by tests: resolves once no standup turn is running. */
  async settled(): Promise<void> {
    while (this.running !== null) await this.running;
  }

  /** At the end of a cycle: writes the day's update once its time has come. */
  run(): void {
    if (this.running !== null || this.stopped || !this.d.store.open) return;
    const policy = this.d.policy();
    if (!policy.enabled) return;
    try {
      const now = this.now;
      if (now.getTime() < this.pausedUntil) return;
      const due = dueToday(now, policy);
      if (due === null || now < due) return;
      const dueIso = due.toISOString();
      if (this.handledDue === dueIso) return;
      if (this.d.store.standups.scheduledSince(dueIso)) {
        this.handledDue = dueIso;
        return;
      }
      if (!this.d.login.mayLaunch()) return;
      this.handledDue = dueIso;
      this.wake('scheduled');
    } catch (err) {
      this.d.errors.record({
        source: 'cycle',
        message: `Deciding whether to write the standup failed: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
    }
  }

  /** The operator asked for one now, whatever the time and `standup.enabled`. */
  writeNow(): StandupStart {
    if (this.stopped || !this.d.store.open) return { ok: false, why: 'LubbDubb is shutting down.' };
    if (this.running !== null) return { ok: false, why: 'A standup update is being written already.' };
    if (this.now.getTime() < this.pausedUntil)
      return {
        ok: false,
        why: `Standup turns are paused on a usage limit until ${new Date(this.pausedUntil).toISOString()}.`,
      };
    if (!this.d.login.mayLaunch()) return { ok: false, why: `Standup turns are held: ${LOGIN_HELD_WHY}.` };
    try {
      return { ok: true, id: this.wake('asked') };
    } catch (err) {
      this.d.errors.record({
        source: 'cycle',
        message: `Starting the standup failed: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
      return { ok: false, why: `Starting the standup failed: ${(err as Error).message}` };
    }
  }

  private get now(): Date {
    return (this.d.now ?? (() => new Date()))();
  }

  private post(kind: FeedKind, wakeId: string, text: string): void {
    this.d.feed.append({ goal: null, wakeId, kind, text: `Standup: ${text}` });
  }

  private wake(cause: StandupCause): string {
    const { store } = this.d;
    const now = this.now;
    const id = (this.d.newId ?? randomUUID)();
    const last = store.standups.lastOk();
    const floor = now.getTime() - MAX_SPAN_MS;
    const sinceMs = last === null ? now.getTime() - DAY_MS : Math.max(floor, Date.parse(last.startedAt));
    const since = new Date(sinceMs).toISOString();
    const issues = new Map((store.world.getWorldBaseline()?.issues ?? []).map((i) => [i.number, i.title]));
    const items = this.d.upcoming() ?? [];
    const message = renderStandupMessage({
      since,
      now: now.toISOString(),
      cause,
      feed: store.supervisor.listFeedSince(since, STANDUP_FEED_KINDS, FEED_ROWS),
      issueTitle: (n) => issues.get(n) ?? null,
      supervisors: store.supervisor
        .list()
        .filter((s) => s.status !== 'retired' && isIssueKey(s.goal))
        .map((s) => ({
          goal: s.goal,
          status: s.status,
          nextTimerAt: store.supervisor.pendingTimers(s.goal)[0]?.dueAt ?? null,
        })),
      running: items.filter((i) => i.status === 'dispatching'),
      waiting: items.filter((i) => i.status === 'waiting'),
      last: last?.text == null ? null : { startedAt: last.startedAt, text: last.text },
      signals: store.signals.listSignals(),
    });
    store.standups.startStandup(id, cause, since);
    this.post('woke', id, cause === 'asked' ? 'writing an update, as asked.' : 'writing the daily update.');
    this.running = Promise.resolve()
      .then(() => this.d.brain.write({ standupId: id, message }))
      .catch((err: unknown): TurnOutcome => ({
        kind: 'failed',
        why: (err as Error).message,
        usage: null,
        unlaunched: true,
      }))
      .then((outcome) => this.record(id, outcome))
      .catch((err: unknown) => {
        this.d.errors.record({
          source: 'cycle',
          message: `Recording the standup failed: ${(err as Error).message}`,
          detail: (err as Error).stack ?? null,
        });
      })
      .finally(() => {
        this.running = null;
      });
    return id;
  }

  private record(id: string, outcome: TurnOutcome): void {
    if (this.stopped || !this.d.store.open) return;
    const costUsd = outcome.usage?.costUsd ?? null;
    const { standups } = this.d.store;
    this.d.login.settle(outcome);
    if (outcome.kind === 'unauthenticated') {
      standups.endStandup(id, { status: 'unauthenticated', why: outcome.why, costUsd });
      this.handledDue = null;
      return;
    }
    if (outcome.kind === 'limited') {
      const reset = outcome.resetsAt === null ? NaN : Date.parse(outcome.resetsAt);
      this.pausedUntil = Math.max(this.pausedUntil, Number.isFinite(reset) ? reset : this.now.getTime() + HOUR_MS);
      const why = `hit a usage limit; standups pause until ${new Date(this.pausedUntil).toISOString()}`;
      standups.endStandup(id, { status: 'limited', why, costUsd });
      this.post('error', id, `the turn ${why}.`);
      return;
    }
    const parsed =
      outcome.kind === 'failed' ? { ok: false as const, why: outcome.why } : parseStandup(outcome.text ?? '');
    if (!parsed.ok) {
      standups.endStandup(id, { status: 'failed', why: parsed.why, costUsd });
      this.post('error', id, `no update was written: ${parsed.why}`);
      return;
    }
    standups.endStandup(id, { status: 'ok', text: parsed.text, costUsd });
    this.post('decided', id, 'the update is ready in the Today’s standup card on Home.');
  }
}

/** Today's local time for the update, or null on a day it is not written. */
export function dueToday(now: Date, policy: Pick<StandupPolicy, 'time' | 'weekdaysOnly'>): Date | null {
  const day = now.getDay();
  if (policy.weekdaysOnly && (day === 0 || day === 6)) return null;
  const minute = standupMinuteOfDay(policy.time);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), Math.floor(minute / 60), minute % 60);
}
