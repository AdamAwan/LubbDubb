import { entryScope } from '../signals/entries.js';
import type { ProjectSignal, SignalEntry, SignalRefresh, SignalRefreshStatus } from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/signals.md#the-record

interface SignalRow {
  name: string;
  summary: string;
  fetched_at: string;
  fresh_until: string;
  refresh_id: string;
}

interface EntryRow {
  signal: string;
  scope: string;
  feature: number | null;
  module: string | null;
  summary: string;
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
  entries?: readonly SignalEntry[];
  freshForMinutes: number;
}

/** An entry a refresh wrote that was new, or whose summary differs from the one it replaced. */
export interface ChangedEntry {
  signal: string;
  entry: SignalEntry;
}

export class SignalStore {
  constructor(private readonly ctx: StoreContext) {}

  startRefresh(id: string): void {
    this.ctx
      .prep(`INSERT INTO signal_refreshes (id, started_at, status) VALUES (?, ?, 'running')`)
      .run(id, this.ctx.now());
  }

  /** A failed or limited refresh writes no signal: the old summaries stand. Answers the entries an ok one changed. */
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
  ): ChangedEntry[] {
    const now = this.ctx.now();
    const changed: ChangedEntry[] = [];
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
      for (const s of end.signals ?? []) {
        upsert.run(s.name, s.summary, now, new Date(Date.parse(now) + s.freshForMinutes * 60_000).toISOString(), id);
        changed.push(...this.replaceEntries(s.name, s.entries ?? []));
      }
      if (end.retryLeftOutMinutes !== undefined)
        this.ctx
          .prep(`UPDATE project_signals SET fresh_until=? WHERE fresh_until <= ?`)
          .run(new Date(Date.parse(now) + end.retryLeftOutMinutes * 60_000).toISOString(), now);
    });
    tx();
    return changed;
  }

  private replaceEntries(signal: string, entries: readonly SignalEntry[]): ChangedEntry[] {
    const before = new Map(this.entryRows(signal).map((row) => [row.scope, row.summary]));
    this.ctx.prep(`DELETE FROM signal_entries WHERE signal = ?`).run(signal);
    const insert = this.ctx.prep(
      `INSERT INTO signal_entries (signal, scope, feature, module, summary, position) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const changed: ChangedEntry[] = [];
    entries.forEach((entry, position) => {
      const scope = entryScope(entry);
      insert.run(signal, scope, entry.feature, entry.module, entry.summary, position);
      if (before.get(scope) !== entry.summary) changed.push({ signal, entry });
    });
    return changed;
  }

  private entryRows(signal?: string): EntryRow[] {
    return (
      signal === undefined
        ? this.ctx.prep(`SELECT * FROM signal_entries ORDER BY signal, position`).all()
        : this.ctx.prep(`SELECT * FROM signal_entries WHERE signal = ? ORDER BY position`).all(signal)
    ) as EntryRow[];
  }

  /** On boot: no refresh turn survives a restart. */
  failRunning(why: string): void {
    this.ctx
      .prep(`UPDATE signal_refreshes SET status='failed', summary=?, ended_at=? WHERE status='running'`)
      .run(why, this.ctx.now());
  }

  listSignals(): ProjectSignal[] {
    const rows = this.ctx.prep(`SELECT * FROM project_signals ORDER BY name ASC`).all() as SignalRow[];
    const entries = new Map<string, SignalEntry[]>();
    for (const row of this.entryRows()) {
      const list = entries.get(row.signal) ?? [];
      list.push({ feature: row.feature, module: row.module, summary: row.summary });
      entries.set(row.signal, list);
    }
    return rows.map((row) => ({
      name: row.name,
      summary: row.summary,
      entries: entries.get(row.name) ?? [],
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
    const row = this.ctx
      .prep(`SELECT COUNT(*) AS n FROM signal_refreshes WHERE started_at >= ? AND status <> 'unauthenticated'`)
      .get(iso) as {
      n: number;
    };
    return row.n;
  }

  /** Signals no refresh has returned since `iso`. */
  dropSignalsFetchedBefore(iso: string): number {
    const gone = this.ctx.prep(`DELETE FROM project_signals WHERE fetched_at < ?`).run(iso).changes;
    this.ctx.prep(`DELETE FROM signal_entries WHERE signal NOT IN (SELECT name FROM project_signals)`).run();
    return gone;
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
