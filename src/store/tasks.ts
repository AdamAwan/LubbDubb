import { nanoid } from 'nanoid';
import type Database from 'better-sqlite3';
import { ACTIVE_TASK_STATUS_SQL } from '../tasks.js';
import type { ExtraMcpServer, Task, TaskSummary } from '../types.js';
import { columnNames, type ColumnMigrations, type TableRebuild } from './migrate.js';
import type { StoreContext } from './context.js';
import { RowList, type HeldRow } from './rowList.js';
import type { TextFiles } from './textFiles.js';

// → docs/spec/store.md, docs/spec/store.md#held-lists, docs/spec/store.md#the-files

export const TASK_REBUILDS: readonly TableRebuild[] = [
  {
    table: 'tasks',
    keyedOn: 'prompt',
    copy: (old, db) => {
      const carried = new Set(columnNames(db, old));
      const columns = ['rowid', ...columnNames(db, 'tasks').filter((c) => carried.has(c))].join(', ');
      return `INSERT INTO tasks (${columns}) SELECT ${columns} FROM ${old}`;
    },
  },
];

export const TASK_COLUMNS: ColumnMigrations = { tasks: { start_head: 'TEXT' } };

const TASK_SQL = `SELECT t.* FROM tasks t`;

const HELD_PROMPTS = 256;

export class TaskStore {
  private readonly summaries: RowList<TaskSummary>;
  private readonly prompts = new Map<string, string>();

  constructor(
    private readonly ctx: StoreContext,
    private readonly promptFiles: TextFiles,
  ) {
    this.summaries = new RowList(ctx.db, {
      all: () =>
        (
          ctx
            .prep(`SELECT rowid, ${SUMMARY_COLUMNS} FROM tasks ORDER BY created_at DESC, rowid ASC`)
            .all() as HeldTaskRow[]
        ).map(heldSummary),
      one: (id) => {
        const row = ctx.prep(`SELECT rowid, ${SUMMARY_COLUMNS} FROM tasks WHERE id=?`).get(id) as
          HeldTaskRow | undefined;
        return row === undefined ? undefined : heldSummary(row);
      },
      before: (a, b) =>
        a.value.createdAt > b.value.createdAt || (a.value.createdAt === b.value.createdAt && a.rowid < b.rowid),
    });
  }

  createTask(
    input: Omit<
      Task,
      | 'id'
      | 'createdAt'
      | 'updatedAt'
      | 'status'
      | 'agentId'
      | 'originTitle'
      | 'originSummary'
      | 'dispatchReason'
      | 'rule'
      | 'ciChecks'
      | 'mcpServers'
      | 'model'
      | 'effort'
      | 'permissionMode'
      | 'permissionAutoApprove'
      | 'profile'
      | 'profileSource'
    > & {
      status?: Task['status'];
      originTitle?: string | null;
      originSummary?: string | null;
      dispatchReason?: string | null;
      rule?: string | null;
      ciChecks?: string[] | null;
      mcpServers?: ExtraMcpServer[] | null;
      model?: string | null;
      effort?: string | null;
      permissionMode?: string | null;
      permissionAutoApprove?: boolean | null;
      profile?: string | null;
      profileSource?: string | null;
    },
  ): Task {
    const ts = this.ctx.now();
    const task: Task = {
      id: `task_${nanoid(10)}`,
      status: input.status ?? 'queued',
      agentId: null,
      createdAt: ts,
      updatedAt: ts,
      kind: input.kind,
      title: input.title,
      prompt: input.prompt,
      branch: input.branch,
      originRef: input.originRef,
      originTitle: input.originTitle ?? null,
      originSummary: input.originSummary ?? null,
      dispatchReason: input.dispatchReason ?? null,
      rule: input.rule ?? null,
      ciChecks: input.ciChecks ?? null,
      mcpServers: input.mcpServers ?? null,
      model: input.model ?? null,
      effort: input.effort ?? null,
      permissionMode: input.permissionMode ?? null,
      permissionAutoApprove: input.permissionAutoApprove ?? null,
      profile: input.profile ?? null,
      profileSource: input.profileSource ?? null,
    };
    const row = taskToRow(task);
    if (task.prompt !== '') this.promptFiles.write(task.id, task.prompt);
    this.ctx
      .prep(
        `INSERT INTO tasks (id, kind, title, branch, origin_ref, origin_title, origin_summary, dispatch_reason, rule, ci_checks, mcp_servers, model, effort, permission_mode, permission_auto_approve, profile, profile_source, status, agent_id, created_at, updated_at)
         VALUES (@id, @kind, @title, @branch, @originRef, @originTitle, @originSummary, @dispatchReason, @rule, @ciChecks, @mcpServers, @model, @effort, @permissionMode, @permissionAutoApprove, @profile, @profileSource, @status, @agentId, @createdAt, @updatedAt)`,
      )
      .run(row);
    this.summaries.changed(task.id);
    return task;
  }

  updateTask(id: string, patch: Partial<Pick<Task, 'status' | 'agentId' | 'branch'>>): void {
    const existing = this.getTask(id);
    if (!existing) throw new Error(`Task ${id} not found`);
    const next = { ...existing, ...patch, updatedAt: this.ctx.now() };
    this.ctx
      .prep(`UPDATE tasks SET status=@status, agent_id=@agentId, branch=@branch, updated_at=@updatedAt WHERE id=@id`)
      .run({ id, status: next.status, agentId: next.agentId, branch: next.branch, updatedAt: next.updatedAt });
    this.summaries.changed(id);
  }

  /** The pull request head a code worker on a `pr:<n>` origin started from. → docs/spec/supervisor.md#events */
  setStartHead(id: string, sha: string): void {
    this.ctx.prep(`UPDATE tasks SET start_head=? WHERE id=?`).run(sha, id);
    this.summaries.changed(id);
  }

  /** Code tasks with a start head that ended `done` in the window `(after, until]`. */
  listEndedWithStartHead(
    after: string,
    until: string,
  ): { id: string; originRef: string; title: string; startHead: string }[] {
    const rows = this.ctx
      .prep(
        `SELECT id, origin_ref, title, start_head FROM tasks
         WHERE start_head IS NOT NULL AND status='done' AND updated_at > ? AND updated_at <= ?`,
      )
      .all(after, until) as { id: string; origin_ref: string; title: string; start_head: string }[];
    return rows.map((r) => ({ id: r.id, originRef: r.origin_ref, title: r.title, startHead: r.start_head }));
  }

  getTask(id: string): Task | null {
    const row = this.ctx.prep(`${TASK_SQL} WHERE t.id=?`).get(id) as TaskSummaryRow | undefined;
    return row ? this.withPrompt(row) : null;
  }

  listTasks(): readonly TaskSummary[] {
    return this.summaries.list();
  }

  listTasksTouchedSince(since: string): TaskSummary[] {
    const rows = this.ctx
      .prep(
        `SELECT ${SUMMARY_COLUMNS} FROM tasks WHERE status IN ${ACTIVE_TASK_STATUS_SQL}
         UNION SELECT ${SUMMARY_COLUMNS} FROM tasks WHERE updated_at > ?
         ORDER BY created_at DESC`,
      )
      .all(since) as TaskSummaryRow[];
    return rows.map(rowToSummary);
  }

  listGoalTasks(goalRef: string, prRefs: readonly string[]): TaskSummary[] {
    const under = `${goalRef.replace(/[\\%_]/g, (c) => `\\${c}`)}:%`;
    const inPrs = prRefs.length > 0 ? ` OR origin_ref IN (${prRefs.map(() => '?').join(', ')})` : '';
    const rows = this.ctx.db
      .prepare(
        `SELECT ${SUMMARY_COLUMNS} FROM tasks
          WHERE origin_ref = ? OR origin_ref LIKE ? ESCAPE '\\'${inPrs}
          ORDER BY created_at DESC`,
      )
      .all(goalRef, under, ...prRefs) as TaskSummaryRow[];
    return rows.map(rowToSummary);
  }

  listOutstandingTasks(): Task[] {
    const rows = this.ctx
      .prep(`${TASK_SQL} WHERE t.status IN ${ACTIVE_TASK_STATUS_SQL} ORDER BY t.created_at ASC`)
      .all() as TaskSummaryRow[];
    return rows.map((r) => this.withPrompt(r));
  }

  /** Removes the prompt file of every finished task last touched before `before`, and of every task with no row. */
  compactTaskPrompts(before: string, heldTaskIds: readonly string[]): number {
    const stored = this.promptFiles.ids();
    if (stored.length === 0) return 0;
    const kept = new Set(
      this.ctx.db
        .prepare(
          `SELECT id FROM tasks WHERE id IN (SELECT value FROM json_each(?))
             AND (status IN ${ACTIVE_TASK_STATUS_SQL} OR updated_at >= ?)`,
        )
        .pluck()
        .all(JSON.stringify(stored), before) as string[],
    );
    for (const id of heldTaskIds) kept.add(id);
    let removed = 0;
    for (const id of stored) {
      if (kept.has(id)) continue;
      this.prompts.delete(id);
      if (this.promptFiles.remove(id)) removed += 1;
    }
    return removed;
  }

  findActiveTaskByOrigin(originRef: string): Task | null {
    const row = this.ctx
      .prep(`${TASK_SQL} WHERE t.origin_ref=? AND t.status IN ${ACTIVE_TASK_STATUS_SQL} LIMIT 1`)
      .get(originRef) as TaskSummaryRow | undefined;
    return row ? this.withPrompt(row) : null;
  }

  findActiveTaskByBranch(branch: string): Task | null {
    const row = this.ctx
      .prep(`${TASK_SQL} WHERE t.branch=? AND t.status IN ${ACTIVE_TASK_STATUS_SQL} LIMIT 1`)
      .get(branch) as TaskSummaryRow | undefined;
    return row ? this.withPrompt(row) : null;
  }

  hasActiveTaskOnBranch(branch: string, exceptTaskId: string): boolean {
    const row = this.ctx
      .prep(`SELECT 1 FROM tasks WHERE branch=? AND id<>? AND status IN ${ACTIVE_TASK_STATUS_SQL} LIMIT 1`)
      .get(branch, exceptTaskId);
    return row !== undefined;
  }

  private withPrompt(row: TaskSummaryRow): Task {
    let prompt = this.prompts.get(row.id);
    if (prompt === undefined) {
      prompt = this.promptFiles.read(row.id) ?? '';
      if (this.prompts.size >= HELD_PROMPTS) this.prompts.delete(this.prompts.keys().next().value!);
      this.prompts.set(row.id, prompt);
    }
    return { ...rowToSummary(row), prompt };
  }
}

const SUMMARY_COLUMNS = [
  'id',
  'kind',
  'title',
  'branch',
  'origin_ref',
  'origin_title',
  'origin_summary',
  'dispatch_reason',
  'rule',
  'ci_checks',
  'mcp_servers',
  'model',
  'effort',
  'permission_mode',
  'permission_auto_approve',
  'profile',
  'profile_source',
  'status',
  'agent_id',
  'created_at',
  'updated_at',
].join(', ');

interface TaskSummaryRow {
  id: string;
  kind: string;
  title: string;
  branch: string | null;
  origin_ref: string | null;
  origin_title: string | null;
  origin_summary: string | null;
  dispatch_reason: string | null;
  rule: string | null;
  ci_checks: string | null;
  mcp_servers: string | null;
  model: string | null;
  effort: string | null;
  permission_mode: string | null;
  permission_auto_approve: number | null;
  profile: string | null;
  profile_source: string | null;
  status: string;
  agent_id: string | null;
  created_at: string;
  updated_at: string;
}

type HeldTaskRow = TaskSummaryRow & { rowid: number };

function heldSummary(r: HeldTaskRow): HeldRow<TaskSummary> {
  return { id: r.id, rowid: r.rowid, value: rowToSummary(r) };
}

const RULE_OF_ORIGIN: readonly [RegExp, string][] = [
  [/^pr:\d+:ci$/, 'pr-ci-failing'],
  [/^pr:\d+:ci-gate$/, 'pr-ci-gate'],
  [/^pr:\d+:comments$/, 'pr-review-comment'],
  [/^pr:\d+:mergeable$/, 'pr-base-update'],
];

const CHECKS_IN_REASON = [/has failing CI \(([^)]+)\)/, /waiting on an action \(([^)]+)\)/];

export function backfillTaskDispatchKind(db: Database.Database): void {
  const rows = db
    .prepare(`SELECT id, origin_ref, dispatch_reason FROM tasks WHERE rule IS NULL AND ci_checks IS NULL`)
    .all() as { id: string; origin_ref: string | null; dispatch_reason: string | null }[];
  if (rows.length === 0) return;

  const update = db.prepare(`UPDATE tasks SET rule=@rule, ci_checks=@ciChecks WHERE id=@id`);
  const run = db.transaction((batch: typeof rows) => {
    for (const row of batch) {
      const rule =
        row.origin_ref === null ? null : (RULE_OF_ORIGIN.find(([re]) => re.test(row.origin_ref!))?.[1] ?? null);
      const names =
        row.dispatch_reason === null
          ? null
          : (CHECKS_IN_REASON.map((re) => re.exec(row.dispatch_reason!)?.[1]).find((m) => m !== undefined) ?? null);
      const checks = names === null ? null : names.split(', ').filter((n) => n.length > 0);
      if (rule === null && checks === null) continue;
      update.run({ id: row.id, rule, ciChecks: checks === null ? null : JSON.stringify(checks) });
    }
  });
  run(rows);
}

function parseChecks(raw: string | null): string[] | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const names = parsed.filter((n): n is string => typeof n === 'string');
    return names.length > 0 ? names : null;
  } catch {
    return null;
  }
}

function parseMcpServers(raw: string | null): ExtraMcpServer[] | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const servers = parsed.filter(
      (s): s is ExtraMcpServer =>
        typeof s === 'object' &&
        s !== null &&
        typeof (s as ExtraMcpServer).key === 'string' &&
        typeof (s as ExtraMcpServer).command === 'string' &&
        Array.isArray((s as ExtraMcpServer).args),
    );
    return servers.length > 0 ? servers : null;
  } catch {
    return null;
  }
}

function taskToRow(task: Task) {
  return {
    ...task,
    ciChecks: task.ciChecks === null ? null : JSON.stringify(task.ciChecks),
    permissionAutoApprove: task.permissionAutoApprove === null ? null : task.permissionAutoApprove ? 1 : 0,
    mcpServers: task.mcpServers === null ? null : JSON.stringify(task.mcpServers),
  };
}

function rowToSummary(r: TaskSummaryRow): TaskSummary {
  return {
    id: r.id,
    kind: r.kind as Task['kind'],
    title: r.title,
    branch: r.branch,
    originRef: r.origin_ref,
    originTitle: r.origin_title,
    originSummary: r.origin_summary,
    dispatchReason: r.dispatch_reason,
    rule: r.rule,
    ciChecks: parseChecks(r.ci_checks),
    mcpServers: parseMcpServers(r.mcp_servers),
    model: r.model,
    effort: r.effort,
    permissionMode: r.permission_mode ?? null,
    permissionAutoApprove: r.permission_auto_approve === null ? null : r.permission_auto_approve === 1,
    profile: r.profile ?? null,
    profileSource: r.profile_source ?? null,
    status: r.status as Task['status'],
    agentId: r.agent_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
