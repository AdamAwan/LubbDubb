import { randomUUID } from 'node:crypto';
import type { StoreContext } from './context.js';
import type {
  LocalQueueAsker,
  LocalQueueEntry,
  LocalQueueKind,
  LocalQueueLimit,
  LocalQueueStatus,
  LocalQueueStep,
} from '../types.js';

// → docs/spec/37-the-local-queue.md#the-entry

const OPEN_SQL = `('queued', 'running')`;

export type LocalQueueEnd = Extract<
  LocalQueueStatus,
  'passed' | 'failed' | 'killed' | 'skipped' | 'blocked' | 'dropped'
>;

export interface LocalQueueRequest {
  goal: number;
  kind: LocalQueueKind;
  items: string[];
  ref: string;
  askedBy: LocalQueueAsker;
  why: string;
}

export class LocalQueueStore {
  constructor(private readonly ctx: StoreContext) {}

  /** Adds a request, or updates the goal's open one in place, keeping its position. */
  request(input: LocalQueueRequest): { entry: LocalQueueEntry; created: boolean } {
    const open = this.openForGoal(input.goal);
    if (open !== null) {
      const items = open.status === 'running' ? open.items : input.items;
      this.ctx
        .prep(
          `UPDATE local_queue SET items = ?, why = ?, ref = CASE WHEN status = 'queued' THEN ? ELSE ref END WHERE id = ?`,
        )
        .run(JSON.stringify(items), input.why, input.ref, open.id);
      return { entry: this.get(open.id)!, created: false };
    }
    const id = randomUUID();
    this.ctx
      .prep(
        `INSERT INTO local_queue (id, goal, kind, items, ref, asked_by, why, position, status, requested_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)`,
      )
      .run(
        id,
        input.goal,
        input.kind,
        JSON.stringify(input.items),
        input.ref,
        input.askedBy,
        input.why,
        this.nextPosition(),
        this.ctx.now(),
      );
    return { entry: this.get(id)!, created: true };
  }

  get(id: string): LocalQueueEntry | null {
    const row = this.ctx.prep(`SELECT * FROM local_queue WHERE id = ?`).get(id) as Row | undefined;
    return row ? toEntry(row) : null;
  }

  openForGoal(goal: number): LocalQueueEntry | null {
    const row = this.ctx
      .prep(`SELECT * FROM local_queue WHERE goal = ? AND status IN ${OPEN_SQL} ORDER BY requested_at DESC LIMIT 1`)
      .get(goal) as Row | undefined;
    return row ? toEntry(row) : null;
  }

  latestForGoal(goal: number): LocalQueueEntry | null {
    const row = this.ctx
      .prep(`SELECT * FROM local_queue WHERE goal = ? ORDER BY requested_at DESC, rowid DESC LIMIT 1`)
      .get(goal) as Row | undefined;
    return row ? toEntry(row) : null;
  }

  running(): LocalQueueEntry | null {
    const row = this.ctx.prep(`SELECT * FROM local_queue WHERE status = 'running' LIMIT 1`).get() as Row | undefined;
    return row ? toEntry(row) : null;
  }

  queued(): LocalQueueEntry[] {
    return (
      this.ctx.prep(`SELECT * FROM local_queue WHERE status = 'queued' ORDER BY position, requested_at`).all() as Row[]
    ).map(toEntry);
  }

  recent(limit: number): LocalQueueEntry[] {
    return (
      this.ctx
        .prep(`SELECT * FROM local_queue WHERE status NOT IN ${OPEN_SQL} ORDER BY ended_at DESC, rowid DESC LIMIT ?`)
        .all(limit) as Row[]
    ).map(toEntry);
  }

  /** Puts the named queued entries first, in the order given, each with its reason; the rest keep their order after them. */
  order(entries: readonly { id: string; reason: string }[]): void {
    const named = new Map(entries.map((e) => [e.id, e.reason]));
    const rest = this.queued().filter((e) => !named.has(e.id));
    const set = this.ctx.prep(
      `UPDATE local_queue SET position = ?, order_reason = COALESCE(?, order_reason) WHERE id = ?`,
    );
    let position = 1;
    for (const { id, reason } of entries) set.run(position++, reason, id);
    for (const e of rest) set.run(position++, null, e.id);
  }

  start(id: string, input: { commit: string | null; head: string | null; integration: string | null }): void {
    this.ctx
      .prep(
        `UPDATE local_queue SET kills = CASE WHEN commit_sha IS ? THEN kills ELSE 0 END,
           status = 'running', started_at = ?, commit_sha = ?, head_sha = ?, integration_sha = ?,
           run_id = ?, steps = '[]', dispatched_at = NULL, ended_at = NULL, end_reason = NULL, limit_hit = NULL
         WHERE id = ? AND status = 'queued'`,
      )
      .run(input.commit, this.ctx.now(), input.commit, input.head, input.integration, randomUUID().slice(0, 8), id);
  }

  dispatched(id: string): void {
    this.ctx
      .prep(`UPDATE local_queue SET dispatched_at = COALESCE(dispatched_at, ?) WHERE id = ?`)
      .run(this.ctx.now(), id);
  }

  step(id: string, name: string, detail: string | null): LocalQueueStep {
    const entry = this.get(id);
    const step: LocalQueueStep = { name, at: this.ctx.now(), detail };
    if (entry === null) return step;
    this.ctx.prep(`UPDATE local_queue SET steps = ? WHERE id = ?`).run(JSON.stringify([...entry.steps, step]), id);
    return step;
  }

  /** Ends an open entry. Only an open entry ends: the second of two racing ends changes nothing. */
  end(id: string, status: LocalQueueEnd, reason: string | null, limit: LocalQueueLimit | null = null): boolean {
    const result = this.ctx
      .prep(
        `UPDATE local_queue SET status = ?, ended_at = ?, end_reason = ?, limit_hit = ?,
           kills = kills + CASE WHEN ? = 'killed' THEN 1 ELSE 0 END
         WHERE id = ? AND status IN ${OPEN_SQL}`,
      )
      .run(status, this.ctx.now(), reason, limit, status, id);
    return result.changes > 0;
  }

  /** Puts a settled entry back at the end of the queue, on the same request. */
  requeue(id: string, reason: string): boolean {
    const result = this.ctx
      .prep(
        `UPDATE local_queue SET status = 'queued', position = ?, order_reason = ?, ended_at = NULL, started_at = NULL,
           dispatched_at = NULL, steps = '[]'
         WHERE id = ? AND status NOT IN ${OPEN_SQL}`,
      )
      .run(this.nextPosition(), reason, id);
    return result.changes > 0;
  }

  private nextPosition(): number {
    const row = this.ctx.prep(`SELECT MAX(position) AS p FROM local_queue WHERE status = 'queued'`).get() as {
      p: number | null;
    };
    return (row.p ?? 0) + 1;
  }
}

interface Row {
  id: string;
  goal: number;
  kind: string;
  items: string;
  ref: string;
  asked_by: string;
  why: string;
  position: number;
  order_reason: string | null;
  status: string;
  commit_sha: string | null;
  head_sha: string | null;
  integration_sha: string | null;
  kills: number;
  steps: string;
  requested_at: string;
  started_at: string | null;
  dispatched_at: string | null;
  ended_at: string | null;
  end_reason: string | null;
  limit_hit: string | null;
  run_id: string | null;
}

function toEntry(row: Row): LocalQueueEntry {
  return {
    id: row.id,
    goal: row.goal,
    kind: row.kind as LocalQueueKind,
    items: JSON.parse(row.items) as string[],
    ref: row.ref,
    askedBy: row.asked_by as LocalQueueAsker,
    why: row.why,
    position: row.position,
    orderReason: row.order_reason,
    status: row.status as LocalQueueStatus,
    commit: row.commit_sha,
    head: row.head_sha,
    integration: row.integration_sha,
    kills: row.kills,
    steps: JSON.parse(row.steps) as LocalQueueStep[],
    requestedAt: row.requested_at,
    startedAt: row.started_at,
    dispatchedAt: row.dispatched_at,
    endedAt: row.ended_at,
    endReason: row.end_reason,
    limit: row.limit_hit as LocalQueueLimit | null,
    runId: row.run_id,
  };
}
