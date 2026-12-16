import { entryScope } from '../signals/entries.js';
import type { ProjectSignal, SignalEntry, SignalRefresh, SignalRefreshStatus } from '../types.js';
import type { StoreContext } from './context.js';
import type { ColumnMigrations } from './migrate.js';

// → docs/spec/signals.md#the-record

/** Leaves out the signals named by one bound JSON list: those a script keeps. */
const NOT_KEPT_BY_SCRIPT = `name NOT IN (SELECT value FROM json_each(?))`;

export const SIGNAL_COLUMNS: ColumnMigrations = {
  signal_refreshes: { script: 'TEXT' },
  project_signals: { changed_at: 'TEXT' },
};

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
  script: string | null;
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

  /** `script` names the script that keeps a signal; null for a model turn. */
  startRefresh(id: string, script: string | null = null): void {
    this.ctx
      .prep(`INSERT INTO signal_refreshes (id, started_at, status, script) VALUES (?, ?, 'running', ?)`)
      .run(id, this.ctx.now(), script);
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
      /** Signals a script keeps, which a turn's retry leaves alone. */
      keptByScripts?: readonly string[];
      /** A script's run: a signal it gives back unchanged keeps the time it last changed. */
      changedOnlyIfDifferent?: boolean;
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
        `INSERT INTO project_signals (name, summary, fetched_at, fresh_until, refresh_id, changed_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET summary=excluded.summary, fetched_at=excluded.fetched_at,
           fresh_until=excluded.fresh_until, refresh_id=excluded.refresh_id,
           changed_at=COALESCE(excluded.changed_at, project_signals.changed_at, project_signals.fetched_at)`,
      );
      const before = this.ctx.prep(`SELECT summary FROM project_signals WHERE name = ?`);
      for (const s of end.signals ?? []) {
        const was = (before.get(s.name) as { summary: string } | undefined)?.summary;
        const hadEntries = this.entryRows(s.name).length;
        const entries = this.replaceEntries(s.name, s.entries ?? []);
        const same =
          end.changedOnlyIfDifferent === true &&
          was === s.summary &&
          entries.length === 0 &&
          hadEntries === (s.entries ?? []).length;
        const fresh = new Date(Date.parse(now) + s.freshForMinutes * 60_000).toISOString();
        upsert.run(s.name, s.summary, now, fresh, id, same ? null : now);
        changed.push(...entries);
      }
      if (end.retryLeftOutMinutes !== undefined)
        this.ctx
          .prep(`UPDATE project_signals SET fresh_until=? WHERE fresh_until <= ? AND ${NOT_KEPT_BY_SCRIPT}`)
          .run(
            new Date(Date.parse(now) + end.retryLeftOutMinutes * 60_000).toISOString(),
            now,
            JSON.stringify(end.keptByScripts ?? []),
          );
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

  /** How many signals are stored, and the soonest any of them goes stale; `except` names ones left out. */
  freshness(except: readonly string[] = []): { count: number; soonest: string | null } {
    const row = this.ctx
      .prep(`SELECT COUNT(*) AS n, MIN(fresh_until) AS soonest FROM project_signals WHERE ${NOT_KEPT_BY_SCRIPT}`)
      .get(JSON.stringify(except)) as {
      n: number;
      soonest: string | null;
    };
    return { count: row.n, soonest: row.soonest };
  }

  staleNames(nowIso: string, except: readonly string[] = []): string[] {
    const rows = this.ctx
      .prep(`SELECT name FROM project_signals WHERE fresh_until <= ? AND ${NOT_KEPT_BY_SCRIPT} ORDER BY name ASC`)
      .all(nowIso, JSON.stringify(except)) as { name: string }[];
    return rows.map((row) => row.name);
  }

  /** A script that could not keep its signal: the old summary stands, and is retried at `iso`. */
  retrySignalAt(name: string, iso: string): void {
    this.ctx.prep(`UPDATE project_signals SET fresh_until=? WHERE name=?`).run(iso, name);
  }

  /** When a refresh last changed a signal: a script's run that gave one back unchanged is not one. */
  lastFetchedAt(): string | null {
    const row = this.ctx.prep(`SELECT MAX(COALESCE(changed_at, fetched_at)) AS at FROM project_signals`).get() as {
      at: string | null;
    };
    return row.at;
  }

  /** A model turn's: a script's refresh is not one. */
  lastOk(): SignalRefresh | null {
    const row = this.ctx
      .prep(
        `SELECT * FROM signal_refreshes WHERE status='ok' AND script IS NULL ORDER BY started_at DESC, rowid DESC LIMIT 1`,
      )
      .get() as RefreshRow | undefined;
    return row === undefined ? null : refreshFrom(row);
  }

  /** The newest turns' refreshes; with `scripts`, the scripts' runs among them. */
  listRefreshes(limit: number, scripts = false): SignalRefresh[] {
    const rows = this.ctx
      .prep(`SELECT * FROM signal_refreshes WHERE ? OR script IS NULL ORDER BY started_at DESC, rowid DESC LIMIT ?`)
      .all(scripts ? 1 : 0, limit) as RefreshRow[];
    return rows.map(refreshFrom);
  }

  /** Model turns only: a script costs no turn and is not held to `signals.wakesPerHour`. */
  countStartedSince(iso: string): number {
    const row = this.ctx
      .prep(
        `SELECT COUNT(*) AS n FROM signal_refreshes WHERE started_at >= ? AND status <> 'unauthenticated' AND script IS NULL`,
      )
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
    script: row.script,
  };
}
