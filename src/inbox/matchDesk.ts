import type { TurnOutcome } from '../agents/headlessTurn.js';
import type { ErrorRecorder } from '../errorLog.js';
import type { InboxFiles } from './inboxFiles.js';
import {
  candidates,
  goalPrint,
  isFresh,
  itemPrint,
  parseMatch,
  renderMatchMessage,
  type RelatedGoal,
} from './matchJudge.js';
import type { InboxBrain } from './runner.js';

// → docs/spec/16-inbox.md#coming-back

const HOUR_MS = 60 * 60_000;

interface InboxMatchDeskDeps {
  files: InboxFiles;
  brain: InboxBrain;
  errors: ErrorRecorder;
  now?: () => number;
}

/** Judges which Later items belong with a goal, one goal at a time, when its verdict is missing or stale. */
export class InboxMatchDesk {
  private readonly wanted = new Map<number, RelatedGoal>();
  private running: Promise<void> | null = null;
  private pausedUntil = 0;
  private stopped = false;
  private readonly now: () => number;

  constructor(private readonly d: InboxMatchDeskDeps) {
    this.now = d.now ?? Date.now;
  }

  stop(): void {
    this.stopped = true;
    this.d.brain.stop?.();
  }

  /** @public awaited by tests: resolves once no match turn is running. */
  async settled(): Promise<void> {
    while (this.running !== null) await this.running;
  }

  /** The goal page asked for this goal's matches: judge it if its verdict is missing or stale. */
  want(goal: RelatedGoal): void {
    this.wanted.set(goal.number, goal);
    this.run();
  }

  run(): void {
    if (this.running !== null || this.stopped || !this.d.files.enabled || this.now() < this.pausedUntil) return;
    this.guarded('Starting an inbox match', () => {
      const items = this.d.files.readLater();
      const judgements = this.d.files.readJudgements();
      for (const [number, goal] of this.wanted) {
        this.wanted.delete(number);
        if (isFresh(judgements[number], goal, items)) continue;
        const seen = items.map(itemPrint);
        const shown = candidates(items, goal);
        if (shown.length === 0) return this.save(goal, seen, { kind: 'ok', usage: null, text: '{"related":[]}' }, []);
        return this.judge(
          goal,
          seen,
          shown.map((item) => item.id),
          renderMatchMessage(goal, shown),
        );
      }
    });
  }

  private judge(goal: RelatedGoal, seen: string[], shown: string[], message: string): void {
    this.running = Promise.resolve()
      .then(() => this.d.brain.judge({ message }))
      .catch((err: unknown): TurnOutcome => ({ kind: 'failed', why: (err as Error).message, usage: null }))
      .then((outcome) => this.guarded('Recording an inbox match', () => this.save(goal, seen, outcome, shown)))
      .finally(() => {
        this.running = null;
      })
      .then(() => this.run());
  }

  private save(goal: RelatedGoal, seen: string[], outcome: TurnOutcome, shown: string[]): void {
    if (this.stopped) return;
    if (outcome.kind === 'limited') {
      const reset = outcome.resetsAt === null ? NaN : Date.parse(outcome.resetsAt);
      this.pausedUntil = Number.isFinite(reset) ? reset : this.now() + HOUR_MS;
      this.wanted.set(goal.number, goal);
      return;
    }
    const parsed =
      outcome.kind === 'failed'
        ? ({ ok: false, why: outcome.why } as const)
        : parseMatch(outcome.text ?? '', new Set(shown));
    this.d.files.saveJudgement(goal.number, {
      goal: goalPrint(goal),
      seen,
      related: parsed.ok ? parsed.related : [],
      judgedAt: new Date(this.now()).toISOString(),
      failure: parsed.ok ? null : parsed.why,
    });
    if (!parsed.ok)
      this.d.errors.record({
        source: 'cycle',
        message: `The inbox match for #${goal.number} failed: ${parsed.why}`,
        detail: null,
      });
  }

  private guarded(what: string, fn: () => void): void {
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
}
