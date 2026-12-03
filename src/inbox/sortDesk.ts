import type { TurnOutcome } from '../agents/headlessTurn.js';
import type { ErrorRecorder } from '../errorLog.js';
import type { InboxDrop, Issue } from '../types.js';
import type { InboxFiles } from './inboxFiles.js';
import type { InboxBrain } from './runner.js';
import { parseSort } from './sortAnswer.js';
import { renderSortMessage } from './sortMessage.js';

// → docs/spec/16-inbox.md#sorting-a-drop

const HOUR_MS = 60 * 60_000;

interface InboxSortDeskDeps {
  files: InboxFiles;
  brain: InboxBrain;
  errors: ErrorRecorder;
  issues: () => readonly Issue[];
  containerTypes: readonly string[] | undefined;
  now?: () => number;
}

/** Sorts one new drop at a time, oldest first, with a headless turn. */
export class InboxSortDesk {
  private running: Promise<void> | null = null;
  private pausedUntil = 0;
  private stopped = false;
  private maybeNew = true;
  private readonly now: () => number;

  constructor(private readonly d: InboxSortDeskDeps) {
    this.now = d.now ?? Date.now;
  }

  /** A drop left `sorting` by a restart is sorted again. */
  start(): void {
    this.guarded('Resetting inbox drops left mid-sort', () => {
      for (const drop of this.d.files.list())
        if (drop.status === 'sorting') this.d.files.save({ ...drop, status: 'new' });
    });
  }

  stop(): void {
    this.stopped = true;
    this.d.brain.stop?.();
  }

  /** @public awaited by tests: resolves once no sorting turn is running. */
  async settled(): Promise<void> {
    while (this.running !== null) await this.running;
  }

  /** A drop was saved or set back to `new`: the next run looks for it. */
  nudge(): void {
    this.maybeNew = true;
    this.run();
  }

  run(): void {
    if (this.running !== null || this.stopped || !this.maybeNew || !this.d.files.enabled) return;
    if (this.now() < this.pausedUntil) return;
    this.guarded('Starting an inbox sort', () => {
      const next = this.d.files
        .list()
        .reverse()
        .find((drop) => drop.status === 'new');
      if (next === undefined) this.maybeNew = false;
      else this.sort(next);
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

  private sort(drop: InboxDrop): void {
    const { files } = this.d;
    files.save({ ...drop, status: 'sorting', failure: null });
    const images = drop.images.map((image) => ({ name: image.name, path: files.imagePath(drop, image.file) }));
    const { message, shown } = renderSortMessage(drop, images, this.d.issues(), this.d.containerTypes);
    this.running = Promise.resolve()
      .then(() => this.d.brain.sort({ message, readable: files.dropsFolder! }))
      .catch((err: unknown): TurnOutcome => ({ kind: 'failed', why: (err as Error).message, usage: null }))
      .then((outcome) => this.guarded('Recording an inbox sort', () => this.record(drop.id, outcome, shown)))
      .finally(() => {
        this.running = null;
      })
      .then(() => this.run());
  }

  private record(id: string, outcome: TurnOutcome, shown: ReadonlySet<number>): void {
    if (this.stopped) return;
    const current = this.d.files.get(id);
    if (current === null) return;
    const fail = (why: string): void => this.d.files.save({ ...current, status: 'failed', failure: why });
    if (outcome.kind === 'limited') {
      const reset = outcome.resetsAt === null ? NaN : Date.parse(outcome.resetsAt);
      this.pausedUntil = Number.isFinite(reset) ? reset : this.now() + HOUR_MS;
      this.d.files.save({ ...current, status: 'new' });
      return;
    }
    if (outcome.kind === 'failed') return fail(outcome.why);
    const parsed = parseSort(outcome.text ?? '', shown);
    if (!parsed.ok) return fail(parsed.why);
    this.d.files.save({ ...current, status: 'sorted', failure: null, items: parsed.items });
  }
}
