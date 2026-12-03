import type { ProjectSignal, SignalRefresh, SignalRefreshStatus } from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/18-signals.md#the-record

interface SignalRow {
  name: string;
  summary: string;
  fetched_at: string;
  fresh_until: string;
  refresh_id: string;
}

interface RefreshRow {
  id: string;
  started_at: string;
  ended_at: string | null;
  status: SignalRefreshStatus;
  summary: string | null;
  cost_usd: number | null;
}

export interface KeptSignal {
  name: string;
  summary: string;
  freshForMinutes: number;
}

export class SignalStore {
  constructor(private readonly ctx: StoreContext) {}

  startRefresh(id: string): void {
    this.ctx
      .prep(`INSERT INTO signal_refreshes (id, started_at, status) VALUES (?, ?, 'running')`)
      .run(id, this.ctx.now());
  }

  /** A failed or limited refresh writes no signal: the old summaries stand. */
  endRefresh(
    id: string,
    end: {
      status: Exclude<SignalRefreshStatus, 'running'>;
      summary: string;
      costUsd: number | null;
      signals?: readonly KeptSignal[];
      /** An ok refresh: a stale signal it left out is retried after this many minutes. */
      retryLeftOutMinutes?: number;
    },
  ): void {
    const now = this.ctx.now();
    const tx = this.ctx.db.transaction(() => {
      this.ctx
        .prep(`UPDATE signal_refreshes SET status=?, summary=?, cost_usd=?, ended_at=? WHERE id=?`)
        .run(end.status, end.summary, end.costUsd, now, id);
      if (end.status !== 'ok') return;
      const upsert = this.ctx.prep(
        `INSERT INTO project_signals (name, summary, fetched_at, fresh_until, refresh_id) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET summary=excluded.summary, fetched_at=excluded.fetched_at,
           fresh_until=excluded.fresh_until, refresh_id=excluded.refresh_id`,
      );
      for (const s of end.signals ?? [])
        upsert.run(s.name, s.summary, now, new Date(Date.parse(now) + s.freshForMinutes * 60_000).toISOString(), id);
      if (end.retryLeftOutMinutes !== undefined)
        this.ctx
          .prep(`UPDATE project_signals SET fresh_until=? WHERE fresh_until <= ?`)
          .run(new Date(Date.parse(now) + end.retryLeftOutMinutes * 60_000).toISOString(), now);
    });
    tx();
  }

  /** On boot: no refresh turn survives a restart. */
  failRunning(why: string): void {
    this.ctx
      .prep(`UPDATE signal_refreshes SET status='failed', summary=?, ended_at=? WHERE status='running'`)
      .run(why, this.ctx.now());
  }

  listSignals(): ProjectSignal[] {
    const rows = this.ctx.prep(`SELECT * FROM project_signals ORDER BY name ASC`).all() as SignalRow[];
    return rows.map((row) => ({
      name: row.name,
      summary: row.summary,
      fetchedAt: row.fetched_at,
      freshUntil: row.fresh_until,
      refreshId: row.refresh_id,
    }));
  }

  /** How many signals are stored, and the soonest any of them goes stale. */
  freshness(): { count: number; soonest: string | null } {
    const row = this.ctx.prep(`SELECT COUNT(*) AS n, MIN(fresh_until) AS soonest FROM project_signals`).get() as {
      n: number;
      soonest: string | null;
    };
    return { count: row.n, soonest: row.soonest };
  }

  staleNames(nowIso: string): string[] {
    const rows = this.ctx
      .prep(`SELECT name FROM project_signals WHERE fresh_until <= ? ORDER BY name ASC`)
      .all(nowIso) as { name: string }[];
    return rows.map((row) => row.name);
  }

  /** When a refresh last wrote a signal. */
  lastFetchedAt(): string | null {
    const row = this.ctx.prep(`SELECT MAX(fetched_at) AS at FROM project_signals`).get() as { at: string | null };
    return row.at;
  }

  lastOk(): SignalRefresh | null {
    const row = this.ctx
      .prep(`SELECT * FROM signal_refreshes WHERE status='ok' ORDER BY started_at DESC, rowid DESC LIMIT 1`)
      .get() as RefreshRow | undefined;
    return row === undefined ? null : refreshFrom(row);
  }

  listRefreshes(limit: number): SignalRefresh[] {
    const rows = this.ctx
      .prep(`SELECT * FROM signal_refreshes ORDER BY started_at DESC, rowid DESC LIMIT ?`)
      .all(limit) as RefreshRow[];
    return rows.map(refreshFrom);
  }

  countStartedSince(iso: string): number {
    const row = this.ctx.prep(`SELECT COUNT(*) AS n FROM signal_refreshes WHERE started_at >= ?`).get(iso) as {
      n: number;
    };
    return row.n;
  }

  /** Signals no refresh has returned since `iso`. */
  dropSignalsFetchedBefore(iso: string): number {
    return this.ctx.prep(`DELETE FROM project_signals WHERE fetched_at < ?`).run(iso).changes;
  }

  /** Keeps a running refresh whatever its age: it is still to be ended. */
  deleteRefreshesBefore(iso: string): number {
    return this.ctx.prep(`DELETE FROM signal_refreshes WHERE started_at < ? AND status <> 'running'`).run(iso).changes;
  }
}

function refreshFrom(row: RefreshRow): SignalRefresh {
  return {
    id: row.id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    status: row.status,
    summary: row.summary,
    costUsd: row.cost_usd,
  };
}
