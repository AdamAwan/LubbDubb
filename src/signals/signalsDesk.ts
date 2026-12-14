import { randomUUID } from 'node:crypto';
import type { TurnOutcome } from '../agents/headlessTurn.js';
import type { ErrorRecorder } from '../errorLog.js';
import type { ChangedEntry } from '../store/signals.js';
import type { Store } from '../store/store.js';
import type { SupervisorFeed } from '../supervisor/feed.js';
import { LOGIN_HELD_WHY, type LoginPort } from '../supervisor/loginGate.js';
import type { FeedKind, SignalRefreshStatus } from '../types.js';
import { parseSignals } from './answer.js';
import type { SignalsBrain } from './brain.js';
import { renderSignalsMessage, type SignalOwners } from './message.js';
import type { SignalsPolicy } from './policy.js';

// → docs/spec/signals.md#when-it-wakes

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

interface SignalsDeskDeps {
  store: Store;
  feed: SupervisorFeed;
  errors: ErrorRecorder;
  brain: SignalsBrain;
  policy: () => SignalsPolicy;
  /** Why a turn that reads the signals will run soon, or null when none will. */
  neededSoon: (now: Date) => string | null;
  /** Wakes the owners of the entries a refresh changed; answers how many were told. */
  entriesChanged: (refreshId: string, changed: readonly ChangedEntry[]) => number;
  /** The live features and modules an entry can be scoped to. */
  owners: () => SignalOwners;
  /** Holds the turn while the Claude login is refused. → docs/spec/supervisor.md#a-login-that-has-expired */
  login: LoginPort;
  now?: () => Date;
  newId?: () => string;
}

type SignalsStart = { ok: true; id: string } | { ok: false; why: string };

export class SignalsDesk {
  private running: Promise<void> | null = null;
  private pausedUntil = 0;
  private budgetHeld = false;
  private stopped = false;

  constructor(private readonly d: SignalsDeskDeps) {}

  start(): void {
    this.d.store.signals.failRunning('LubbDubb restarted while the signals turn ran.');
  }

  stop(): void {
    this.stopped = true;
    this.d.brain.stop?.();
  }

  /** @public awaited by tests: resolves once no signals turn is running. */
  async settled(): Promise<void> {
    while (this.running !== null) await this.running;
  }

  run(): void {
    if (this.running !== null || !this.d.policy().enabled) return;
    this.guarded('Deciding whether to refresh the project signals', () => this.maybeWake());
  }

  /** The operator's ask: every signal, whatever its freshness or who needs it. */
  refreshNow(): SignalsStart {
    if (this.stopped || !this.d.store.open) return { ok: false, why: 'LubbDubb is shutting down.' };
    if (this.running !== null) return { ok: false, why: 'The project signals are being refreshed already.' };
    const now = this.now;
    if (now.getTime() < this.pausedUntil)
      return {
        ok: false,
        why: `Signals refreshes are paused on a usage limit until ${new Date(this.pausedUntil).toISOString()}.`,
      };
    if (!this.d.login.mayLaunch()) return { ok: false, why: `Signals refreshes are held: ${LOGIN_HELD_WHY}.` };
    try {
      return {
        ok: true,
        id: this.wake('the operator asked for every signal now', now, true),
      };
    } catch (err) {
      this.d.errors.record({
        source: 'cycle',
        message: `Starting the signals refresh failed: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
      return { ok: false, why: `Starting the signals refresh failed: ${(err as Error).message}` };
    }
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
    this.d.feed.append({ goal: null, wakeId, kind, text: `Signals: ${text}` });
  }

  private maybeWake(): void {
    const now = this.now;
    if (now.getTime() < this.pausedUntil) return;
    const needed = this.d.neededSoon(now);
    if (needed === null) return;
    const stale = this.whyStale(now);
    if (stale === null) return;
    const { wakesPerHour } = this.d.policy();
    if (this.d.store.signals.countStartedSince(new Date(now.getTime() - HOUR_MS).toISOString()) >= wakesPerHour) {
      if (!this.budgetHeld)
        this.post('refused', null, `not refreshed, because ${wakesPerHour} turns already ran this hour.`);
      this.budgetHeld = true;
      return;
    }
    this.budgetHeld = false;
    if (!this.d.login.mayLaunch()) return;
    this.wake(`${stale}, and ${needed}`, now);
  }

  private whyStale(now: Date): string | null {
    const { signals } = this.d.store;
    const { count, soonest } = signals.freshness();
    if (count === 0) {
      const last = signals.lastOk();
      if (last !== null && now.getTime() - Date.parse(last.startedAt) < DAY_MS) return null;
      return 'no project signal is stored';
    }
    if (soonest === null || Date.parse(soonest) > now.getTime()) return null;
    const stale = signals.staleNames(now.toISOString());
    if (stale.length === 0) return null;
    return `${stale.length} signal(s) are stale (${stale.join(', ')})`;
  }

  private wake(why: string, now: Date, all = false): string {
    const id = (this.d.newId ?? randomUUID)();
    const message = renderSignalsMessage({
      why,
      now,
      signals: this.d.store.signals.listSignals(),
      all,
      owners: this.d.owners(),
    });
    this.d.store.signals.startRefresh(id);
    this.post('woke', id, `refreshing, because ${why}.`);
    this.running = Promise.resolve()
      .then(() => this.d.brain.refresh({ refreshId: id, message }))
      .catch((err: unknown): TurnOutcome => ({
        kind: 'failed',
        why: (err as Error).message,
        usage: null,
        unlaunched: true,
      }))
      .then((outcome) => this.guarded('Recording the signals refresh', () => this.record(id, outcome)))
      .finally(() => {
        this.running = null;
      });
    return id;
  }

  private pauseUntil(resetsAt: string | null): string {
    const reset = resetsAt === null ? NaN : Date.parse(resetsAt);
    this.pausedUntil = Math.max(this.pausedUntil, Number.isFinite(reset) ? reset : this.now.getTime() + HOUR_MS);
    return new Date(this.pausedUntil).toISOString();
  }

  private record(id: string, outcome: TurnOutcome): void {
    this.d.login.settle(outcome);
    const costUsd = outcome.usage?.costUsd ?? null;
    const { signals } = this.d.store;
    const fail = (status: Exclude<SignalRefreshStatus, 'running' | 'ok'>, summary: string, text: string): void => {
      signals.endRefresh(id, { status, summary, costUsd });
      this.post('error', id, text);
    };
    if (outcome.kind === 'unauthenticated') {
      signals.endRefresh(id, { status: 'unauthenticated', summary: outcome.why, costUsd });
      return;
    }
    if (outcome.kind === 'limited') {
      const why = `hit a usage limit; refreshes pause until ${this.pauseUntil(outcome.resetsAt)}`;
      fail('limited', why, `the signals turn ${why}.`);
      return;
    }
    if (outcome.kind === 'failed') {
      fail('failed', outcome.why, `the signals turn failed: ${outcome.why}`);
      return;
    }
    const policy = this.d.policy();
    const parsed = parseSignals(outcome.text ?? '', policy);
    if (!parsed.ok) {
      fail('failed', parsed.why, `no signal was kept: ${parsed.why}.`);
      return;
    }
    const changed = signals.endRefresh(id, {
      status: 'ok',
      summary: parsed.summary,
      costUsd,
      signals: parsed.signals,
      retryLeftOutMinutes: policy.minFreshMinutes,
    });
    const cutoff = new Date(this.now.getTime() - policy.dropAfterDays * DAY_MS).toISOString();
    const gone = signals.dropSignalsFetchedBefore(cutoff);
    const told = changed.length > 0 ? this.d.entriesChanged(id, changed) : 0;
    const notes = [
      changed.length > 0
        ? `${changed.length} entr${changed.length === 1 ? 'y' : 'ies'} changed, ${told} supervisor wake(s)`
        : null,
      parsed.dropped.length > 0 ? `${parsed.dropped.length} dropped` : null,
      gone > 0 ? `${gone} not returned for ${policy.dropAfterDays} days removed` : null,
    ].filter((n): n is string => n !== null);
    const extra = notes.length > 0 ? ` (${notes.join('; ')})` : '';
    this.post('decided', id, `kept ${parsed.signals.length} signal(s)${extra}. ${parsed.summary}`);
  }
}
