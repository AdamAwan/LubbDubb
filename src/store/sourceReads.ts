import type { Reading, ReadRun, ReadSpec } from '../types.js';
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

  /** Newest first. */
  recentRuns(limit: number): ReadRun[] {
    return (this.ctx.prep(`SELECT * FROM read_runs ORDER BY id DESC LIMIT ?`).all(limit) as RunRow[]).map(runFrom);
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
