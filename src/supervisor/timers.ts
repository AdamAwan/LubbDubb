import type { ErrorRecorder } from '../errorLog.js';
import { enqueueArrivals } from './arrivals.js';
import type { SupervisorDeps } from './deps.js';
import { raiseWatchLimits, startWatches, watchLimitReached } from './watch.js';

// → docs/spec/post-merge.md#timers

const MIN_MINUTES = 5;
const MAX_MINUTES = 14 * 24 * 60;
const MAX_PENDING = 5;

export function timerRefusal(input: {
  now: Date;
  inMinutes: number;
  pending: number;
  watchLimitAt: string | null;
  awaitingArrival: boolean;
}): string | null {
  const { now, inMinutes, pending, watchLimitAt } = input;
  if (!Number.isInteger(inMinutes) || inMinutes < MIN_MINUTES)
    return `a timer is at least ${MIN_MINUTES} minutes ahead`;
  if (inMinutes > MAX_MINUTES) return 'a timer is at most 14 days ahead';
  if (pending >= MAX_PENDING) return `the goal already holds ${pending} pending timers; the most is ${MAX_PENDING}`;
  if (input.awaitingArrival)
    return (
      'the goal is merged and has not reached any environment yet. The harness wakes you with an `arrived` ' +
      'event when it does, so there is nothing to check on until then; set timers once the watch has started'
    );
  if (watchLimitReached(watchLimitAt, now))
    return `the maximum watch ended at ${watchLimitAt}: propose a verdict or ask the operator`;
  const dueAt = now.getTime() + inMinutes * 60_000;
  if (watchLimitAt !== null && dueAt > Date.parse(watchLimitAt))
    return `it would fire past the maximum watch, which ends at ${watchLimitAt}`;
  return null;
}

export class TimerDesk {
  private readonly arrived = new Set<string>();
  private readonly limited = new Map<number, string | null>();

  constructor(
    private readonly deps: SupervisorDeps,
    private readonly errors: ErrorRecorder,
  ) {}

  run(): void {
    this.guard('enqueueing arrivals', () => enqueueArrivals(this.deps, this.arrived));
    this.guard('starting watches', () => startWatches(this.deps));
    this.guard('raising watch limits', () => raiseWatchLimits(this.deps, this.limited));
    this.guard('firing timers', () => this.fire());
  }

  private fire(): void {
    const { store, events } = this.deps;
    for (const timer of store.supervisor.dueTimers(this.deps.now().toISOString())) {
      events.enqueue({
        goal: timer.goal,
        kind: 'timer',
        summary: timer.note,
        payload: { timer: timer.id, dueAt: timer.dueAt, setAt: timer.createdAt },
        dedupeKey: `timer:${timer.id}`,
      });
      store.supervisor.markTimerFired(timer.id);
    }
  }

  private guard(what: string, pass: () => void): void {
    try {
      pass();
    } catch (err) {
      this.errors.record({
        source: 'cycle',
        message: `The supervisor timer desk failed ${what}: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
    }
  }
}
