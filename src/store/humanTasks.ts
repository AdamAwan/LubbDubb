import { nanoid } from 'nanoid';
import type Database from 'better-sqlite3';
import { DESK_SETTLED } from '../benchSettlement.js';
import type { HumanTask, HumanTaskInput, HumanTaskKind, HumanTaskStatus } from '../types.js';
import type { ColumnMigrations } from './migrate.js';
import { labelsById, type StoreContext } from './context.js';
import { RowList, type HeldRow } from './rowList.js';

// → docs/spec/store.md

export const HUMAN_TASK_COLUMNS: ColumnMigrations = {
  human_tasks: {
    kind: `TEXT NOT NULL DEFAULT 'ask'`,
    dismissed_at: `TEXT`,
    why_you: `TEXT`,
    blocking: `TEXT`,
    situation: `TEXT`,
  },
};

export function indexHumanTasksByKind(db: Database.Database): void {
  db.exec('CREATE INDEX IF NOT EXISTS idx_human_tasks_kind_origin ON human_tasks(kind, origin_ref)');
}

export function declineRetiredOutcomeRows(db: Database.Database, now: string): void {
  db.prepare(
    `UPDATE human_tasks SET status='declined', resolution=?, updated_at=?, resolved_at=?
      WHERE kind='outcome' AND status='open' AND title LIKE 'Say whether the plan for #%'`,
  ).run(DESK_SETTLED + 'the bench no longer asks whether the plan turned out right', now, now);
}

export class HumanTaskStore {
  private readonly all: RowList<HumanTask>;

  constructor(private readonly ctx: StoreContext) {
    this.all = new RowList(ctx.db, {
      all: () =>
        (
          ctx.prep(`SELECT rowid, * FROM human_tasks ORDER BY created_at ASC, rowid ASC`).all() as HeldHumanTaskRow[]
        ).map(heldHumanTask),
      one: (id) => {
        const row = ctx.prep(`SELECT rowid, * FROM human_tasks WHERE id=?`).get(id) as HeldHumanTaskRow | undefined;
        return row === undefined ? undefined : heldHumanTask(row);
      },
      before: (a, b) =>
        a.value.createdAt < b.value.createdAt || (a.value.createdAt === b.value.createdAt && a.rowid < b.rowid),
    });
  }

  recordHumanTask(
    input: HumanTaskInput & {
      agentId: string | null;
      taskId: string | null;
      originRef: string | null;
      partId?: string | null;
      kind?: HumanTaskKind;
    },
  ): { task: HumanTask; created: boolean } {
    const ts = this.ctx.now();
    const kind: HumanTaskKind = input.kind ?? 'ask';
    const existing = this.ctx
      .prep(`SELECT * FROM human_tasks WHERE agent_id IS ? AND origin_ref IS ? AND title=? AND kind=?`)
      .get(input.agentId, input.originRef, input.title, kind) as HumanTaskRow | undefined;
    if (existing) {
      const whyYou = input.whyYou ?? existing.why_you;
      const blocking = input.blocking ?? existing.blocking;
      const situation = input.situation ?? existing.situation;
      this.ctx
        .prep(`UPDATE human_tasks SET detail=?, why_you=?, blocking=?, situation=?, updated_at=? WHERE id=?`)
        .run(input.detail, whyYou, blocking, situation, ts, existing.id);
      this.all.changed(existing.id);
      return {
        task: { ...rowToHumanTask(existing), detail: input.detail, whyYou, blocking, situation, updatedAt: ts },
        created: false,
      };
    }
    const task: HumanTask = {
      id: `hum_${nanoid(10)}`,
      title: input.title,
      detail: input.detail,
      whyYou: input.whyYou ?? null,
      blocking: input.blocking ?? null,
      situation: input.situation ?? null,
      originRef: input.originRef,
      partId: input.partId ?? null,
      kind,
      agentId: input.agentId,
      taskId: input.taskId,
      status: 'open',
      resolution: null,
      createdAt: ts,
      updatedAt: ts,
      resolvedAt: null,
      dismissedAt: null,
    };
    this.ctx
      .prep(
        `INSERT INTO human_tasks (id, title, detail, why_you, blocking, situation, origin_ref, part_id, kind, agent_id, task_id, status, resolution, created_at, updated_at, resolved_at, dismissed_at)
         VALUES (@id, @title, @detail, @whyYou, @blocking, @situation, @originRef, @partId, @kind, @agentId, @taskId, @status, @resolution, @createdAt, @updatedAt, @resolvedAt, @dismissedAt)`,
      )
      .run(task);
    this.all.changed(task.id);
    return { task, created: true };
  }

  getHumanTask(id: string): HumanTask | null {
    const row = this.ctx.prep(`SELECT * FROM human_tasks WHERE id=?`).get(id) as HumanTaskRow | undefined;
    return row ? rowToHumanTask(row) : null;
  }

  humanTaskLabels(ids: string[]): Map<string, string> {
    return labelsById(this.ctx, 'human_tasks', ids);
  }

  listHumanTasks(limit = 100): HumanTask[] {
    const rows = this.ctx
      .prep(`SELECT * FROM human_tasks ORDER BY created_at DESC, rowid DESC LIMIT ?`)
      .all(limit) as HumanTaskRow[];
    return rows.map(rowToHumanTask);
  }

  listAllHumanTasks(): HumanTask[] {
    return this.all.list();
  }

  listHumanTasksForParts(partIds: string[]): HumanTask[] {
    if (partIds.length === 0) return [];
    const holes = partIds.map(() => '?').join(',');
    const rows = this.ctx.db
      .prepare(`SELECT * FROM human_tasks WHERE part_id IN (${holes})`)
      .all(...partIds) as HumanTaskRow[];
    return rows.map(rowToHumanTask);
  }

  listHumanTasksOfKind(kind: HumanTaskKind): HumanTask[] {
    const rows = this.ctx.prep(`SELECT * FROM human_tasks WHERE kind=?`).all(kind) as HumanTaskRow[];
    return rows.map(rowToHumanTask);
  }

  /** Of the kind, resolved (or, while open, raised) at or after `since`. */
  listHumanTasksOfKindSince(kind: HumanTaskKind, since: string): HumanTask[] {
    const rows = this.ctx
      .prep(`SELECT * FROM human_tasks WHERE kind=? AND COALESCE(resolved_at, created_at) >= ?`)
      .all(kind, since) as HumanTaskRow[];
    return rows.map(rowToHumanTask);
  }

  settleHumanTask(id: string, status: Exclude<HumanTaskStatus, 'open'>, resolution: string | null): HumanTask | null {
    const ts = this.ctx.now();
    const result = this.ctx
      .prep(`UPDATE human_tasks SET status=?, resolution=?, updated_at=?, resolved_at=? WHERE id=? AND status='open'`)
      .run(status, resolution, ts, ts, id);
    this.all.changed(id);
    if (result.changes === 0) return null;
    return this.getHumanTask(id);
  }

  reopenHumanTask(id: string, detail: string): HumanTask | null {
    const ts = this.ctx.now();
    const result = this.ctx
      .prep(
        `UPDATE human_tasks SET status='open', resolution=NULL, resolved_at=NULL, dismissed_at=NULL,
           detail=?, created_at=?, updated_at=? WHERE id=? AND status<>'open'`,
      )
      .run(detail, ts, ts, id);
    this.all.changed(id);
    if (result.changes === 0) return null;
    return this.getHumanTask(id);
  }

  dismissHumanTask(id: string): HumanTask | null {
    const ts = this.ctx.now();
    const result = this.ctx
      .prep(
        `UPDATE human_tasks SET dismissed_at=?, updated_at=? WHERE id=? AND status<>'open' AND dismissed_at IS NULL`,
      )
      .run(ts, ts, id);
    this.all.changed(id);
    if (result.changes === 0) return null;
    return this.getHumanTask(id);
  }
}

type HeldHumanTaskRow = HumanTaskRow & { rowid: number };

function heldHumanTask(r: HeldHumanTaskRow): HeldRow<HumanTask> {
  return { id: r.id, rowid: r.rowid, value: rowToHumanTask(r) };
}

interface HumanTaskRow {
  id: string;
  title: string;
  detail: string | null;
  why_you: string | null;
  blocking: string | null;
  situation: string | null;
  origin_ref: string | null;
  part_id: string | null;
  kind: string;
  agent_id: string | null;
  task_id: string | null;
  status: string;
  resolution: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  dismissed_at: string | null;
}

function rowToHumanTask(r: HumanTaskRow): HumanTask {
  return {
    id: r.id,
    title: r.title,
    detail: r.detail,
    whyYou: r.why_you ?? null,
    blocking: r.blocking ?? null,
    situation: r.situation ?? null,
    originRef: r.origin_ref,
    partId: r.part_id,
    kind: r.kind as HumanTaskKind,
    agentId: r.agent_id,
    taskId: r.task_id,
    status: r.status as HumanTaskStatus,
    resolution: r.resolution,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    resolvedAt: r.resolved_at,
    dismissedAt: r.dismissed_at,
  };
}
