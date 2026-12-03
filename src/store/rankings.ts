import type { PriorityRanking, RankingEntry, RankingStatus } from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/14-priorities.md#the-record

interface RankingRow {
  id: string;
  started_at: string;
  ended_at: string | null;
  status: RankingStatus;
  summary: string | null;
  shown: number;
  cost_usd: number | null;
}

export class RankingStore {
  constructor(private readonly ctx: StoreContext) {}

  startRanking(id: string, shown: number): void {
    this.ctx
      .prep(`INSERT INTO priority_rankings (id, started_at, status, shown) VALUES (?, ?, 'running', ?)`)
      .run(id, this.ctx.now(), shown);
  }

  endRanking(
    id: string,
    end: {
      status: Exclude<RankingStatus, 'running'>;
      summary: string;
      costUsd: number | null;
      entries?: RankingEntry[];
    },
  ): void {
    const tx = this.ctx.db.transaction(() => {
      this.ctx
        .prep(`UPDATE priority_rankings SET status=?, summary=?, cost_usd=?, ended_at=? WHERE id=?`)
        .run(end.status, end.summary, end.costUsd, this.ctx.now(), id);
      const insert = this.ctx.prep(
        `INSERT INTO priority_ranking_entries (ranking_id, origin, rank, reason) VALUES (?, ?, ?, ?)`,
      );
      for (const e of end.entries ?? []) insert.run(id, e.origin, e.rank, e.reason);
    });
    tx();
  }

  /** On boot: no ranking turn survives a restart. */
  failRunning(why: string): void {
    this.ctx
      .prep(`UPDATE priority_rankings SET status='failed', summary=?, ended_at=? WHERE status='running'`)
      .run(why, this.ctx.now());
  }

  currentRanking(): PriorityRanking | null {
    const row = this.ctx
      .prep(`SELECT * FROM priority_rankings WHERE status='ok' ORDER BY started_at DESC, rowid DESC LIMIT 1`)
      .get() as RankingRow | undefined;
    return row === undefined ? null : this.withEntries(row);
  }

  listRankings(limit: number): PriorityRanking[] {
    const rows = this.ctx
      .prep(`SELECT * FROM priority_rankings ORDER BY started_at DESC, rowid DESC LIMIT ?`)
      .all(limit) as RankingRow[];
    return rows.map((row) => this.withEntries(row));
  }

  countStartedSince(iso: string): number {
    const row = this.ctx.prep(`SELECT COUNT(*) AS n FROM priority_rankings WHERE started_at >= ?`).get(iso) as {
      n: number;
    };
    return row.n;
  }

  deleteRankingsBefore(iso: string): number {
    const tx = this.ctx.db.transaction(() => {
      this.ctx
        .prep(
          `DELETE FROM priority_ranking_entries WHERE ranking_id IN (SELECT id FROM priority_rankings WHERE started_at < ?)`,
        )
        .run(iso);
      return this.ctx.prep(`DELETE FROM priority_rankings WHERE started_at < ?`).run(iso).changes;
    });
    return tx();
  }

  private withEntries(row: RankingRow): PriorityRanking {
    const entries = this.ctx
      .prep(`SELECT origin, rank, reason FROM priority_ranking_entries WHERE ranking_id=? ORDER BY rank ASC`)
      .all(row.id) as RankingEntry[];
    return {
      id: row.id,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      status: row.status,
      summary: row.summary,
      shown: row.shown,
      costUsd: row.cost_usd,
      entries: entries.map((e) => ({ origin: e.origin, rank: e.rank, reason: e.reason })),
    };
  }
}
