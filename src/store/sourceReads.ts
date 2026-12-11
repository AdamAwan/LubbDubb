import type {
  ReadCondition,
  ReadDeliver,
  Reading,
  ReadRun,
  ReadSpec,
  StandingRead,
  StandingReadStatus,
} from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/26-source-reads.md#the-record

interface RunRow {
  id: number;
  owner: number;
  standing_id: number | null;
  read_key: string;
  spec: string;
  status: Reading['status'];
  verdict: Reading['verdict'];
  seen: number | null;
  summary: string;
  rows: string | null;
  row_count: number;
  vals: string;
  detail: string | null;
  started_at: string;
  ms: number;
}

function runFrom(row: RunRow): ReadRun {
  return {
    id: row.id,
    owner: row.owner,
    standing: row.standing_id,
    readKey: row.read_key,
    spec: JSON.parse(row.spec) as ReadSpec,
    status: row.status,
    verdict: row.verdict,
    seen: row.seen,
    summary: row.summary,
    rows: row.rows === null ? null : (JSON.parse(row.rows) as ReadRun['rows']),
    rowCount: row.row_count,
    values: JSON.parse(row.vals) as Record<string, number>,
    detail: row.detail,
    startedAt: row.started_at,
    ms: row.ms,
  };
}

/** How often each script ran, and how often it answered `unknown`. */
export interface ScriptRunCounts {
  script: string;
  runs: number;
  unknown: number;
  lastAt: string;
}

const ROWS_MAX = 64 * 1024;

interface StandingRow {
  id: number;
  owner: number;
  spec: string;
  every_minutes: number;
  until_at: string | null;
  condition: string;
  deliver: ReadDeliver;
  reason: string;
  status: StandingReadStatus;
  ended_why: string | null;
  created_at: string;
  next_due_at: string;
  last_run_id: number | null;
  unknown_streak: number;
  episode_open: number;
  episodes: number;
  last_answered: string | null;
  prompt: string | null;
  handed_from: number | null;
  proof_item: string | null;
}

function standingFrom(row: StandingRow): StandingRead {
  return {
    id: row.id,
    owner: row.owner,
    spec: JSON.parse(row.spec) as ReadSpec,
    everyMinutes: row.every_minutes,
    untilAt: row.until_at,
    condition: JSON.parse(row.condition) as ReadCondition,
    deliver: row.deliver,
    reason: row.reason,
    status: row.status,
    endedWhy: row.ended_why,
    createdAt: row.created_at,
    nextDueAt: row.next_due_at,
    lastRunId: row.last_run_id,
    unknownStreak: row.unknown_streak,
    episodeOpen: row.episode_open === 1,
    episodes: row.episodes,
    lastAnswered: row.last_answered,
    prompt: row.prompt,
    handedFrom: row.handed_from,
    proofItem: row.proof_item,
  };
}

/** What a reading changes on its standing read. */
export interface StandingProgress {
  lastRunId: number;
  nextDueAt: string;
  unknownStreak: number;
  episodeOpen: boolean;
  episodes: number;
  lastAnswered: string | null;
}

export class SourceReadStore {
  constructor(private readonly ctx: StoreContext) {}

  /** Records a run. A personal script's rows are never stored; rows past 64 KB are cut to what fits. */
  recordRun(input: {
    owner: number;
    standing: number | null;
    readKey: string;
    spec: ReadSpec;
    personal: boolean;
    reading: Reading;
    startedAt: string;
    ms: number;
  }): ReadRun {
    const { reading } = input;
    const row = this.ctx
      .prep(
        `INSERT INTO read_runs (owner, standing_id, read_key, spec, script, status, verdict, seen, summary, rows,
           row_count, vals, detail, personal, started_at, ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(
        input.owner,
        input.standing,
        input.readKey,
        JSON.stringify(input.spec),
        input.spec.kind === 'script' ? input.spec.script : null,
        reading.status,
        reading.verdict,
        reading.seen,
        reading.summary,
        input.personal || reading.rows === null ? null : boundedRows(reading.rows),
        reading.rowCount,
        JSON.stringify(reading.values),
        reading.detail,
        input.personal ? 1 : 0,
        input.startedAt,
        input.ms,
      ) as RunRow;
    return runFrom(row);
  }

  /** The newest answered run of this read started at or after `since`, kept with its rows. */
  freshAnswer(readKey: string, since: string): ReadRun | null {
    const row = this.ctx
      .prep(
        `SELECT * FROM read_runs WHERE read_key = ? AND started_at >= ? AND status = 'answered' AND personal = 0
         ORDER BY id DESC LIMIT 1`,
      )
      .get(readKey, since) as RunRow | undefined;
    return row === undefined ? null : runFrom(row);
  }

  getRun(id: number): ReadRun | null {
    const row = this.ctx.prep(`SELECT * FROM read_runs WHERE id = ?`).get(id) as RunRow | undefined;
    return row === undefined ? null : runFrom(row);
  }

  /** Newest first; with `owner`, only that supervisor's. */
  recentRuns(limit: number, owner: number | null = null): ReadRun[] {
    const rows =
      owner === null
        ? this.ctx.prep(`SELECT * FROM read_runs ORDER BY id DESC LIMIT ?`).all(limit)
        : this.ctx.prep(`SELECT * FROM read_runs WHERE owner = ? ORDER BY id DESC LIMIT ?`).all(owner, limit);
    return (rows as RunRow[]).map(runFrom);
  }

  scriptRunCounts(): ScriptRunCounts[] {
    return this.ctx
      .prep(
        `SELECT script, COUNT(*) AS runs, SUM(CASE WHEN status = 'unknown' THEN 1 ELSE 0 END) AS unknown,
           MAX(started_at) AS lastAt
         FROM read_runs WHERE script IS NOT NULL GROUP BY script`,
      )
      .all() as ScriptRunCounts[];
  }
  addStanding(input: {
    owner: number;
    spec: ReadSpec;
    everyMinutes: number;
    untilAt: string | null;
    condition: ReadCondition;
    deliver: ReadDeliver;
    reason: string;
    nextDueAt: string;
    lastRunId: number | null;
    lastAnswered: string | null;
    prompt?: string | null;
    proofItem?: string | null;
  }): StandingRead {
    const row = this.ctx
      .prep(
        `INSERT INTO standing_reads (owner, spec, every_minutes, until_at, condition, deliver, reason, created_at,
           next_due_at, last_run_id, last_answered, prompt, proof_item)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(
        input.owner,
        JSON.stringify(input.spec),
        input.everyMinutes,
        input.untilAt,
        JSON.stringify(input.condition),
        input.deliver,
        input.reason,
        this.ctx.now(),
        input.nextDueAt,
        input.lastRunId,
        input.lastAnswered,
        input.prompt ?? null,
        input.proofItem ?? null,
      ) as StandingRow;
    return standingFrom(row);
  }

  getStanding(id: number): StandingRead | null {
    const row = this.ctx.prep(`SELECT * FROM standing_reads WHERE id = ?`).get(id) as StandingRow | undefined;
    return row === undefined ? null : standingFrom(row);
  }

  /** An owner's active standing reads, oldest first. */
  activeStanding(owner: number): StandingRead[] {
    return (
      this.ctx
        .prep(`SELECT * FROM standing_reads WHERE owner = ? AND status = 'active' ORDER BY id ASC`)
        .all(owner) as StandingRow[]
    ).map(standingFrom);
  }

  /** How many active standing reads an owner registered itself: its proof reads are the harness's. */
  ownActiveStandingCount(owner: number): number {
    const row = this.ctx
      .prep(`SELECT COUNT(*) AS n FROM standing_reads WHERE owner = ? AND status = 'active' AND proof_item IS NULL`)
      .get(owner) as { n: number };
    return row.n;
  }

  /** The read the harness set up for a goal's proof-plan item, in any status. */
  proofReadOf(owner: number, item: string): StandingRead | null {
    const row = this.ctx
      .prep(`SELECT * FROM standing_reads WHERE owner = ? AND proof_item = ? ORDER BY id DESC LIMIT 1`)
      .get(owner, item) as StandingRow | undefined;
    return row === undefined ? null : standingFrom(row);
  }

  /** Every standing read, newest first. */
  listStanding(limit: number): StandingRead[] {
    return (this.ctx.prep(`SELECT * FROM standing_reads ORDER BY id DESC LIMIT ?`).all(limit) as StandingRow[]).map(
      standingFrom,
    );
  }

  /** Active reads due at `now`, the longest overdue first. */
  dueStanding(now: string, limit: number): StandingRead[] {
    return (
      this.ctx
        .prep(
          `SELECT * FROM standing_reads WHERE status = 'active' AND next_due_at <= ? ORDER BY next_due_at ASC, id ASC LIMIT ?`,
        )
        .all(now, limit) as StandingRow[]
    ).map(standingFrom);
  }

  changeStanding(
    id: number,
    change: Partial<
      Pick<StandingRead, 'everyMinutes' | 'untilAt' | 'condition' | 'deliver' | 'nextDueAt' | 'owner'>
    > & {
      handedFrom?: number;
      proofItem?: null;
    },
  ): void {
    const now = this.getStanding(id);
    if (now === null) return;
    const condition = change.condition ?? now.condition;
    const conditionChanged = JSON.stringify(condition) !== JSON.stringify(now.condition);
    this.ctx
      .prep(
        `UPDATE standing_reads SET every_minutes = ?, until_at = ?, condition = ?, deliver = ?, next_due_at = ?,
           owner = ?, handed_from = ?, proof_item = ?, episode_open = ? WHERE id = ?`,
      )
      .run(
        change.everyMinutes ?? now.everyMinutes,
        change.untilAt === undefined ? now.untilAt : change.untilAt,
        JSON.stringify(condition),
        change.deliver ?? now.deliver,
        change.nextDueAt ?? now.nextDueAt,
        change.owner ?? now.owner,
        change.handedFrom ?? now.handedFrom,
        change.proofItem === undefined ? now.proofItem : change.proofItem,
        conditionChanged ? 0 : now.episodeOpen ? 1 : 0,
        id,
      );
  }

  /** Stops it, or ends it, once: a read already stopped keeps why it stopped. */
  endStanding(id: number, status: Exclude<StandingReadStatus, 'active'>, why: string): boolean {
    return (
      this.ctx
        .prep(`UPDATE standing_reads SET status = ?, ended_why = ? WHERE id = ? AND status = 'active'`)
        .run(status, why, id).changes > 0
    );
  }

  progressStanding(id: number, progress: StandingProgress): void {
    this.ctx
      .prep(
        `UPDATE standing_reads SET last_run_id = ?, next_due_at = ?, unknown_streak = ?, episode_open = ?, episodes = ?,
           last_answered = ? WHERE id = ?`,
      )
      .run(
        progress.lastRunId,
        progress.nextDueAt,
        progress.unknownStreak,
        progress.episodeOpen ? 1 : 0,
        progress.episodes,
        progress.lastAnswered,
        id,
      );
  }

  /** A standing read's readings, newest first. */
  standingRuns(id: number, limit: number): ReadRun[] {
    return (
      this.ctx.prep(`SELECT * FROM read_runs WHERE standing_id = ? ORDER BY id DESC LIMIT ?`).all(id, limit) as RunRow[]
    ).map(runFrom);
  }
}

function boundedRows(rows: readonly unknown[]): string {
  let json = JSON.stringify(rows);
  let keep = rows.length;
  while (json.length > ROWS_MAX && keep > 0) {
    keep = Math.floor(keep / 2);
    json = JSON.stringify(rows.slice(0, keep));
  }
  return json;
}
