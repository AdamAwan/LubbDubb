import { nanoid } from 'nanoid';
import type { Decision } from '../types.js';
import type { ColumnMigrations } from './migrate.js';
import type { StoreContext } from './context.js';

// → docs/spec/14-persistence.md

export const DECISION_COLUMNS: ColumnMigrations = {
  decisions: {
    rule: 'TEXT',
    admission: 'TEXT',
  },
};

export class DecisionStore {
  constructor(private readonly ctx: StoreContext) {}

  /** `taskId` is the task an executed dispatch started, for the trace. */
  recordDecision({
    taskId = null,
    ...input
  }: Omit<Decision, 'id' | 'createdAt' | 'rule' | 'admission'> & { taskId?: string | null }): Decision {
    const decision: Decision = {
      id: `dec_${nanoid(10)}`,
      createdAt: this.ctx.now(),
      rule: input.action.rule ?? null,
      admission: input.action.admission ?? null,
      ...input,
    };
    this.ctx
      .prep(
        `INSERT INTO decisions (id, cycle_id, action, outcome, detail, rule, admission, created_at) VALUES (?,?,?,?,?,?,?,?)`,
      )
      .run(
        decision.id,
        decision.cycleId,
        JSON.stringify(decision.action),
        decision.outcome,
        decision.detail,
        decision.rule,
        decision.admission,
        decision.createdAt,
      );
    if (taskId !== null)
      this.ctx.prep(`INSERT INTO decision_tasks (decision_id, task_id) VALUES (?, ?)`).run(decision.id, taskId);
    return decision;
  }

  getDecision(id: string): Decision | null {
    const row = this.ctx.prep(`SELECT * FROM decisions WHERE id = ?`).get(id) as DecisionRow | undefined;
    return row ? rowToDecision(row) : null;
  }

  /** The decision that started a task, where one was recorded with it. */
  decisionForTask(taskId: string): Decision | null {
    const row = this.ctx
      .prep(
        `SELECT d.* FROM decision_tasks t JOIN decisions d ON d.id = t.decision_id
         WHERE t.task_id = ? ORDER BY d.created_at DESC LIMIT 1`,
      )
      .get(taskId) as DecisionRow | undefined;
    return row ? rowToDecision(row) : null;
  }

  taskOfDecision(id: string): string | null {
    const row = this.ctx.prep(`SELECT task_id FROM decision_tasks WHERE decision_id = ?`).get(id) as
      { task_id: string | null } | undefined;
    return row?.task_id ?? null;
  }

  listDecisions(limit = 200): Decision[] {
    const rows = this.ctx.prep(`SELECT * FROM decisions ORDER BY created_at DESC LIMIT ?`).all(limit) as DecisionRow[];
    return rows.map(rowToDecision);
  }

  listCycleDecisions(cycleId: string): Decision[] {
    const rows = this.ctx
      .prep(`SELECT * FROM decisions WHERE cycle_id = ? ORDER BY created_at DESC`)
      .all(cycleId) as DecisionRow[];
    return rows.map(rowToDecision);
  }

  workItemStateMovesWithin(number: number, windowMs: number): { executed: number; lastHeld: boolean } {
    const since = new Date(Date.parse(this.ctx.now()) - windowMs).toISOString();
    const rows = this.ctx
      .prep(
        `SELECT outcome FROM decisions
         WHERE created_at >= ?
           AND json_extract(action, '$.type') = 'set_work_item_state'
           AND json_extract(action, '$.number') = ?
         ORDER BY created_at DESC`,
      )
      .all(since, number) as { outcome: string }[];
    return {
      executed: rows.filter((r) => r.outcome === 'executed').length,
      lastHeld: rows[0]?.outcome === 'skipped',
    };
  }

  pruneDecisions(before: string, limit: number): number {
    return this.ctx
      .prep(
        `DELETE FROM decisions WHERE rowid IN (
           SELECT rowid FROM decisions WHERE created_at < ? LIMIT ?)`,
      )
      .run(before, limit).changes;
  }

  listDecisionsForGoal(goalRef: string, limit = 200): Decision[] {
    const rows = this.ctx
      .prep(
        `SELECT * FROM decisions
         WHERE json_extract(action, '$.originRef') = ?
            OR (json_extract(action, '$.originRef') > ? AND json_extract(action, '$.originRef') < ?)
         ORDER BY created_at DESC LIMIT ?`,
      )
      // The goal's own ref, then every `ref:…` under it: `;` is the character after `:`, so the range
      // is the prefix, and unlike LIKE it can walk `idx_decisions_origin`.
      .all(goalRef, `${goalRef}:`, `${goalRef};`, limit) as DecisionRow[];
    return rows.map(rowToDecision);
  }
}

interface DecisionRow {
  id: string;
  cycle_id: string;
  action: string;
  outcome: string;
  detail: string;
  rule: string | null;
  admission: string | null;
  created_at: string;
}

function rowToDecision(r: DecisionRow): Decision {
  return {
    id: r.id,
    cycleId: r.cycle_id,
    action: JSON.parse(r.action) as Decision['action'],
    outcome: r.outcome as Decision['outcome'],
    detail: r.detail,
    rule: r.rule,
    admission: r.admission ?? null,
    createdAt: r.created_at,
  };
}
