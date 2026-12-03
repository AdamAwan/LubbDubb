import type { ErrorRecorder } from '../errorLog.js';
import type { Store } from '../store/store.js';
import { DailySweep } from './dailySweep.js';

// → docs/spec/14-persistence.md#history-retention

export interface RetentionSweep {
  transcriptChunks: number;
  decisions: number;
  errors: number;
  taskPrompts: number;
  batches: number;
  freePagesLeft: number;
}

interface HistoryRetentionDeps {
  store: Store;
  retentionDays: number;
  /** `supervisor.feedRetentionDays`; absent keeps every feed row. */
  feedRetentionDays?: number;
  errors: ErrorRecorder;
  now?: () => number;
  batchRows?: number;
}

const BATCH_ROWS = 2000;

const TRANSCRIPT_BATCH_ROWS = 250;

const AGENT_PAGE = 200;

const VACUUM_PAGES = 256;

const EMPTY: RetentionSweep = {
  transcriptChunks: 0,
  decisions: 0,
  errors: 0,
  taskPrompts: 0,
  batches: 0,
  freePagesLeft: 0,
};

function nextTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export class HistoryRetentionDesk {
  private readonly window: DailySweep;
  private readonly feedWindow: DailySweep;
  private running = false;

  constructor(private readonly deps: HistoryRetentionDeps) {
    this.window = new DailySweep(deps.retentionDays, deps.now);
    this.feedWindow = new DailySweep(deps.feedRetentionDays ?? 0, deps.now);
  }

  get enabled(): boolean {
    return this.window.enabled;
  }

  run(): void {
    if (this.feedWindow.due()) {
      this.sweepFeed();
      this.sweepRankings();
      this.sweepStandups();
      this.sweepSignalRefreshes();
    }
    if (this.running || !this.window.due()) return;
    void this.sweep();
  }

  /** → docs/spec/06-feed.md#retention @returns how many feed rows were removed. */
  sweepFeed(): number {
    if (!this.feedWindow.enabled || !this.deps.store.open) return 0;
    try {
      return this.deps.store.supervisor.deleteFeedBefore(this.feedWindow.cutoff());
    } catch (err) {
      this.deps.errors.record({
        source: 'cycle',
        message: `The supervisor feed retention sweep failed: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
      return 0;
    }
  }

  /** → docs/spec/14-priorities.md#the-record */
  private sweepRankings(): void {
    if (!this.feedWindow.enabled || !this.deps.store.open) return;
    try {
      this.deps.store.rankings.deleteRankingsBefore(this.feedWindow.cutoff());
    } catch (err) {
      this.deps.errors.record({
        source: 'cycle',
        message: `The priorities ranking retention sweep failed: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
    }
  }

  /** → docs/spec/17-standup.md#the-record */
  private sweepStandups(): void {
    if (!this.feedWindow.enabled || !this.deps.store.open) return;
    try {
      this.deps.store.standups.deleteStandupsBefore(this.feedWindow.cutoff());
    } catch (err) {
      this.deps.errors.record({
        source: 'cycle',
        message: `The standup retention sweep failed: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
    }
  }

  /** → docs/spec/18-signals.md#the-record */
  private sweepSignalRefreshes(): void {
    if (!this.feedWindow.enabled || !this.deps.store.open) return;
    try {
      this.deps.store.signals.deleteRefreshesBefore(this.feedWindow.cutoff());
    } catch (err) {
      this.deps.errors.record({
        source: 'cycle',
        message: `The signals refresh retention sweep failed: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
    }
  }

  async sweep(): Promise<RetentionSweep> {
    if (!this.enabled || this.running) return { ...EMPTY };
    this.running = true;
    const tally = { ...EMPTY };
    try {
      await this.sweepAll(tally);
    } catch (err) {
      if (this.deps.store.open)
        this.deps.errors.record({
          source: 'cycle',
          message: `The history retention sweep failed: ${(err as Error).message}`,
          detail: (err as Error).stack ?? null,
        });
    } finally {
      this.running = false;
    }
    return tally;
  }

  private async sweepAll(tally: RetentionSweep): Promise<void> {
    const { store } = this.deps;
    const before = this.window.cutoff();
    const held = this.held();
    const rows = this.deps.batchRows ?? BATCH_ROWS;
    const chunkRows = this.deps.batchRows ?? TRANSCRIPT_BATCH_ROWS;

    let after = '';
    for (;;) {
      if (!store.open) return;
      const ids = store.agents.listRetiredAgentIds({ before, ...held, after, limit: AGENT_PAGE });
      if (ids.length === 0) break;
      after = ids[ids.length - 1]!;
      tally.transcriptChunks += await this.batched(tally, () => store.transcripts.deleteTranscripts(ids, chunkRows));
      await nextTurn();
    }
    tally.decisions = await this.batched(tally, () => store.decisions.pruneDecisions(before, rows));
    tally.errors = await this.batched(tally, () => store.errors.pruneErrors(before, rows));
    tally.taskPrompts = await this.batched(tally, () => store.tasks.compactTaskPrompts(before, held.heldTaskIds, rows));
    if (tally.batches > 0) tally.freePagesLeft = await this.reclaim();
  }

  private async batched(tally: RetentionSweep, step: () => number): Promise<number> {
    let total = 0;
    while (this.deps.store.open) {
      const done = step();
      if (done === 0) break;
      total += done;
      tally.batches += 1;
      await nextTurn();
    }
    return total;
  }

  private async reclaim(): Promise<number> {
    const { store } = this.deps;
    let left = Number.POSITIVE_INFINITY;
    while (store.open) {
      const now = store.reclaimFreePages(VACUUM_PAGES);
      if (now === 0 || now >= left) return now;
      left = now;
      await nextTurn();
    }
    return 0;
  }

  private held(): { heldTaskIds: string[]; heldAgentIds: string[] } {
    const { store } = this.deps;
    const tasks = new Set<string>();
    const agents = new Set<string>();
    for (const task of store.tasks.listOutstandingTasks()) {
      tasks.add(task.id);
      if (task.agentId !== null) agents.add(task.agentId);
    }
    for (const ejection of store.ejections.liveEjections()) {
      tasks.add(ejection.taskId);
      agents.add(ejection.agentId);
    }
    for (const escalation of store.escalations.listOpenEscalations())
      if (escalation.agentId !== null) agents.add(escalation.agentId);
    return { heldTaskIds: [...tasks], heldAgentIds: [...agents] };
  }
}
