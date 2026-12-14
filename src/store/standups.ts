import type { Standup, StandupCause, StandupStatus } from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/standup.md#the-record

interface StandupRow {
  id: string;
  started_at: string;
  ended_at: string | null;
  status: StandupStatus;
  cause: StandupCause;
  since: string;
  text: string | null;
  why: string | null;
  cost_usd: number | null;
}

export class StandupStore {
  constructor(private readonly ctx: StoreContext) {}

  startStandup(id: string, cause: StandupCause, since: string): void {
    this.ctx
      .prep(`INSERT INTO standups (id, started_at, status, cause, since) VALUES (?, ?, 'running', ?, ?)`)
      .run(id, this.ctx.now(), cause, since);
  }

  endStandup(
    id: string,
    end: { status: Exclude<StandupStatus, 'running'>; text?: string; why?: string; costUsd: number | null },
  ): void {
    this.ctx
      .prep(`UPDATE standups SET status=?, text=?, why=?, cost_usd=?, ended_at=? WHERE id=?`)
      .run(end.status, end.text ?? null, end.why ?? null, end.costUsd, this.ctx.now(), id);
  }

  /** On boot: no standup turn survives a restart. */
  failRunning(why: string): void {
    this.ctx
      .prep(`UPDATE standups SET status='failed', why=?, ended_at=? WHERE status='running'`)
      .run(why, this.ctx.now());
  }

  lastOk(): Standup | null {
    const row = this.ctx
      .prep(`SELECT * FROM standups WHERE status='ok' ORDER BY started_at DESC, rowid DESC LIMIT 1`)
      .get() as StandupRow | undefined;
    return row === undefined ? null : standupFrom(row);
  }

  /** Whether a scheduled standup started at or after `iso`, however it ended, unless its login was refused. */
  scheduledSince(iso: string): boolean {
    return (
      this.ctx
        .prep(
          `SELECT 1 FROM standups WHERE cause='scheduled' AND started_at >= ? AND status <> 'unauthenticated' LIMIT 1`,
        )
        .get(iso) !== undefined
    );
  }

  listStandups(limit: number): Standup[] {
    const rows = this.ctx
      .prep(`SELECT * FROM standups ORDER BY started_at DESC, rowid DESC LIMIT ?`)
      .all(limit) as StandupRow[];
    return rows.map(standupFrom);
  }

  /** Keeps the newest good update whatever its age: the next one covers the span since it. */
  deleteStandupsBefore(iso: string): number {
    const keep = this.lastOk()?.id ?? '';
    return this.ctx.prep(`DELETE FROM standups WHERE started_at < ? AND id <> ?`).run(iso, keep).changes;
  }
}

function standupFrom(row: StandupRow): Standup {
  return {
    id: row.id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    status: row.status,
    cause: row.cause,
    since: row.since,
    text: row.text,
    why: row.why,
    costUsd: row.cost_usd,
  };
}
