import { nanoid } from 'nanoid';
import type {
  AppErrorDetailQueryRun,
  AppErrorState,
  AppErrorTriageConfidence,
  AppErrorTriageRun,
  AppErrorTriageRunStatus,
  AppErrorTriageSubject,
  AppErrorTriageTrigger,
  AppErrorTriageVerdict,
  PendingAppErrorTriageRun,
} from '../types.js';
import type { StoreContext } from './context.js';
import type { ColumnMigrations } from './migrate.js';

// → docs/spec/store.md, docs/spec/app-errors.md#agent-triage

export const APP_ERROR_TRIAGE_COLUMNS: ColumnMigrations = {
  app_error_triages: { note: 'TEXT' },
};

const RUN_COLUMNS = 'id, status, trigger, subjects, task_id, created_at, settled_at';

/** The identity of a group's episode: what a verdict and a detail read are keyed on. */
export type TriageEpisode = Pick<AppErrorTriageSubject, 'environment' | 'fingerprint' | 'state' | 'anchor'>;

/** One stored verdict, with the episode it is about. */
export interface StoredTriage extends TriageEpisode {
  key: string;
  verdict: AppErrorTriageVerdict;
  goalRef: string | null;
  confidence: AppErrorTriageConfidence;
  reason: string;
  note: string | null;
  runId: string;
  at: string;
}

/** How the environment's detail query went, on the read that ran it. */
export type DetailQueryStatus = 'ok' | 'failed';

/** An episode's latest detail read, and the latest one that ran the detail query. */
export interface StoredDetailRead extends TriageEpisode {
  at: string;
  query: AppErrorDetailQueryRun | null;
}

export class AppErrorTriageStore {
  constructor(private readonly ctx: StoreContext) {}

  /** Null when a run is already open: the partial unique index is the lock. */
  openRun(input: {
    trigger: AppErrorTriageTrigger;
    subjects: AppErrorTriageSubject[];
    briefing: string;
  }): AppErrorTriageRun | null {
    const id = `aet_${nanoid(10)}`;
    const info = this.ctx
      .prep(
        `INSERT OR IGNORE INTO app_error_triage_runs (id, status, trigger, subjects, briefing, created_at)
         VALUES (?, 'pending', ?, ?, ?, ?)`,
      )
      .run(id, input.trigger, JSON.stringify(input.subjects), input.briefing, this.ctx.now());
    return info.changes === 0 ? null : this.getRun(id);
  }

  claimRun(id: string, taskId: string): boolean {
    const info = this.ctx
      .prep(`UPDATE app_error_triage_runs SET status='dispatched', task_id=? WHERE id=? AND status='pending'`)
      .run(taskId, id);
    return info.changes > 0;
  }

  settleRun(id: string): void {
    this.ctx
      .prep(`UPDATE app_error_triage_runs SET status='done', settled_at=? WHERE id=? AND status!='done'`)
      .run(this.ctx.now(), id);
  }

  getRun(id: string): AppErrorTriageRun | null {
    const row = this.ctx.prep(`SELECT ${RUN_COLUMNS} FROM app_error_triage_runs WHERE id=?`).get(id) as
      RunRow | undefined;
    return row ? toRun(row) : null;
  }

  openRunNow(): AppErrorTriageRun | null {
    const row = this.ctx
      .prep(`SELECT ${RUN_COLUMNS} FROM app_error_triage_runs WHERE status IN ('pending', 'dispatched')`)
      .get() as RunRow | undefined;
    return row ? toRun(row) : null;
  }

  /** The one run waiting for its agent, with the briefing it is dispatched with. */
  pendingRun(): PendingAppErrorTriageRun | null {
    const row = this.ctx
      .prep(`SELECT ${RUN_COLUMNS}, briefing FROM app_error_triage_runs WHERE status = 'pending'`)
      .get() as (RunRow & { briefing: string }) | undefined;
    return row ? { ...toRun(row), briefing: row.briefing } : null;
  }

  lastRun(): AppErrorTriageRun | null {
    const row = this.ctx
      .prep(`SELECT ${RUN_COLUMNS} FROM app_error_triage_runs ORDER BY created_at DESC, rowid DESC LIMIT 1`)
      .get() as RunRow | undefined;
    return row ? toRun(row) : null;
  }

  /** How many groups automatic runs opened since `since` put in front of an agent: what the daily cap counts. */
  autoSubjectsSince(since: string): number {
    const row = this.ctx
      .prep(
        `SELECT COALESCE(SUM(CASE WHEN json_valid(subjects) THEN json_array_length(subjects) ELSE 0 END), 0) AS n
           FROM app_error_triage_runs WHERE trigger = 'auto' AND created_at >= ?`,
      )
      .get(since) as { n: number };
    return row.n;
  }

  /** One verdict per episode: a second answer on the same episode replaces the first. */
  recordVerdict(input: Omit<StoredTriage, 'at'>): void {
    this.ctx
      .prep(
        `INSERT INTO app_error_triages
           (environment, fingerprint, state, anchor, error_key, verdict, goal_ref, confidence, reason, note, run_id, at)
         VALUES (@environment, @fingerprint, @state, @anchor, @key, @verdict, @goalRef, @confidence, @reason, @note, @runId, @at)
         ON CONFLICT(environment, fingerprint, state, anchor) DO UPDATE SET
           error_key = excluded.error_key, verdict = excluded.verdict, goal_ref = excluded.goal_ref,
           confidence = excluded.confidence, reason = excluded.reason, note = excluded.note, run_id = excluded.run_id, at = excluded.at`,
      )
      .run({ ...input, at: this.ctx.now() });
  }

  listTriages(): StoredTriage[] {
    return (this.ctx.prep(`SELECT * FROM app_error_triages`).all() as TriageRow[]).map((r) => ({
      environment: r.environment,
      fingerprint: r.fingerprint,
      state: r.state as AppErrorState,
      anchor: r.anchor,
      key: r.error_key,
      verdict: r.verdict as AppErrorTriageVerdict,
      goalRef: r.goal_ref,
      confidence: r.confidence as AppErrorTriageConfidence,
      reason: r.reason,
      note: r.note,
      runId: r.run_id,
      at: r.at,
    }));
  }

  /** The keys a run has written a verdict for. */
  answeredIn(runId: string): Set<string> {
    const rows = this.ctx.prep(`SELECT error_key FROM app_error_triages WHERE run_id = ?`).all(runId) as {
      error_key: string;
    }[];
    return new Set(rows.map((r) => r.error_key));
  }

  recordDetailRead(
    input: TriageEpisode & { key: string; runId: string; taskId: string; queryStatus: DetailQueryStatus | null },
  ): void {
    this.ctx
      .prep(
        `INSERT INTO app_error_detail_reads
           (error_key, environment, fingerprint, state, anchor, run_id, task_id, at, query_status)
         VALUES (@key, @environment, @fingerprint, @state, @anchor, @runId, @taskId, @at, @queryStatus)`,
      )
      .run({ ...input, at: this.ctx.now() });
  }

  /** The latest detail read per episode, and the latest of them that ran the environment's detail query. */
  listDetailReads(): StoredDetailRead[] {
    const rows = this.ctx
      .prep(
        `SELECT e.*, (SELECT q.query_status FROM app_error_detail_reads q
                       WHERE q.environment = e.environment AND q.fingerprint = e.fingerprint AND q.state = e.state
                         AND q.anchor = e.anchor AND q.at = e.query_at AND q.query_status IS NOT NULL
                       ORDER BY q.rowid DESC LIMIT 1) AS query_status
           FROM (SELECT environment, fingerprint, state, anchor, MAX(at) AS at,
                        MAX(CASE WHEN query_status IS NOT NULL THEN at END) AS query_at
                   FROM app_error_detail_reads GROUP BY environment, fingerprint, state, anchor) e`,
      )
      .all() as DetailReadRow[];
    return rows.map((r) => ({
      environment: r.environment,
      fingerprint: r.fingerprint,
      state: r.state as AppErrorState,
      anchor: r.anchor,
      at: r.at,
      query: r.query_at === null ? null : { at: r.query_at, ok: r.query_status === 'ok' },
    }));
  }

  /** Verdicts and reads whose group is not in `held`, and runs settled before `settledBefore`. */
  prune(settledBefore: string, held: readonly { environment: string; fingerprint: string }[]): void {
    const groups = JSON.stringify(held.map((g) => [g.environment, g.fingerprint]));
    this.ctx.db.transaction(() => {
      for (const table of ['app_error_triages', 'app_error_detail_reads'])
        this.ctx
          .prep(
            `DELETE FROM ${table} WHERE NOT EXISTS (SELECT 1 FROM json_each(?) g
               WHERE json_extract(g.value, '$[0]') = ${table}.environment
                 AND json_extract(g.value, '$[1]') = ${table}.fingerprint)`,
          )
          .run(groups);
      this.ctx.prep(`DELETE FROM app_error_triage_runs WHERE status = 'done' AND settled_at < ?`).run(settledBefore);
    })();
  }
}

interface DetailReadRow {
  environment: string;
  fingerprint: string;
  state: string;
  anchor: string;
  at: string;
  query_at: string | null;
  query_status: string | null;
}

function toRun(r: RunRow): AppErrorTriageRun {
  return {
    id: r.id,
    status: r.status as AppErrorTriageRunStatus,
    trigger: r.trigger as AppErrorTriageTrigger,
    subjects: parseSubjects(r.subjects),
    taskId: r.task_id,
    createdAt: r.created_at,
    settledAt: r.settled_at,
  };
}

function parseSubjects(raw: string): AppErrorTriageSubject[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AppErrorTriageSubject[]) : [];
  } catch {
    return [];
  }
}

interface RunRow {
  id: string;
  status: string;
  trigger: string;
  subjects: string;
  task_id: string | null;
  created_at: string;
  settled_at: string | null;
}

interface TriageRow {
  environment: string;
  fingerprint: string;
  state: string;
  anchor: string;
  error_key: string;
  verdict: string;
  goal_ref: string | null;
  confidence: string;
  reason: string;
  note: string | null;
  run_id: string;
  at: string;
}
