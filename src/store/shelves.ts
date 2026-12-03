import { nanoid } from 'nanoid';
import type { Shelf, ShelfStatus } from '../types.js';
import type { StoreContext } from './context.js';
import type { ColumnMigrations } from './migrate.js';

// → docs/spec/15-shelving.md

export const SHELF_COLUMNS: ColumnMigrations = {
  shelves: {},
};

interface Row {
  id: string;
  goal: number;
  origin_ref: string;
  branch: string | null;
  cwd: string;
  agent_id: string;
  task_id: string;
  session_id: string | null;
  question: string;
  escalation_id: string | null;
  reason: string;
  status: ShelfStatus;
  answer: string | null;
  resumed_task_id: string | null;
  shelved_at: string;
  answered_at: string | null;
  settled_at: string | null;
}

const OPEN = `status IN ('shelved', 'answered')`;

export class ShelfStore {
  constructor(private readonly ctx: StoreContext) {}

  shelve(
    input: Pick<
      Shelf,
      'goal' | 'originRef' | 'branch' | 'cwd' | 'agentId' | 'taskId' | 'sessionId' | 'question' | 'reason'
    >,
  ): Shelf {
    const id = `shf_${nanoid(10)}`;
    this.ctx
      .prep(
        `INSERT INTO shelves (id, goal, origin_ref, branch, cwd, agent_id, task_id, session_id, question, reason, shelved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.goal,
        input.originRef,
        input.branch,
        input.cwd,
        input.agentId,
        input.taskId,
        input.sessionId,
        input.question,
        input.reason,
        this.ctx.now(),
      );
    return this.get(id)!;
  }

  get(id: string): Shelf | null {
    const row = this.ctx.prep(`SELECT * FROM shelves WHERE id = ?`).get(id) as Row | undefined;
    return row ? hydrate(row) : null;
  }

  /** Every shelf still holding its origin: shelved, or answered and not yet resumed. */
  open(goal?: number): Shelf[] {
    const rows = this.ctx
      .prep(`SELECT * FROM shelves WHERE ${OPEN} AND (? IS NULL OR goal = ?) ORDER BY shelved_at ASC`)
      .all(goal ?? null, goal ?? null) as Row[];
    return rows.map(hydrate);
  }

  openForOrigin(originRef: string): Shelf | null {
    const row = this.ctx.prep(`SELECT * FROM shelves WHERE ${OPEN} AND origin_ref = ?`).get(originRef) as
      Row | undefined;
    return row ? hydrate(row) : null;
  }

  openOnBranch(branch: string): Shelf | null {
    const row = this.ctx.prep(`SELECT * FROM shelves WHERE ${OPEN} AND branch = ? LIMIT 1`).get(branch) as
      Row | undefined;
    return row ? hydrate(row) : null;
  }

  ofAgent(agentId: string): Shelf | null {
    const row = this.ctx
      .prep(`SELECT * FROM shelves WHERE agent_id = ? ORDER BY shelved_at DESC LIMIT 1`)
      .get(agentId) as Row | undefined;
    return row ? hydrate(row) : null;
  }

  ofEscalation(escalationId: string): Shelf | null {
    const row = this.ctx.prep(`SELECT * FROM shelves WHERE escalation_id = ?`).get(escalationId) as Row | undefined;
    return row ? hydrate(row) : null;
  }

  setEscalation(id: string, escalationId: string): void {
    this.ctx.prep(`UPDATE shelves SET escalation_id = ? WHERE id = ?`).run(escalationId, id);
  }

  /** The operator answered: the shelf stays open, holding its origin, until the resume dispatches. */
  answer(id: string, answer: string): Shelf | null {
    this.ctx
      .prep(`UPDATE shelves SET status = 'answered', answer = ?, answered_at = ? WHERE id = ? AND status = 'shelved'`)
      .run(answer, this.ctx.now(), id);
    return this.get(id);
  }

  resumed(id: string, taskId: string): void {
    this.ctx
      .prep(
        `UPDATE shelves SET status = 'resumed', resumed_task_id = ?, settled_at = ? WHERE id = ? AND status = 'answered'`,
      )
      .run(taskId, this.ctx.now(), id);
  }

  drop(id: string): boolean {
    const changed = this.ctx
      .prep(`UPDATE shelves SET status = 'dropped', settled_at = ? WHERE id = ? AND ${OPEN}`)
      .run(this.ctx.now(), id);
    return changed.changes > 0;
  }
}

function hydrate(row: Row): Shelf {
  return {
    id: row.id,
    goal: row.goal,
    originRef: row.origin_ref,
    branch: row.branch,
    cwd: row.cwd,
    agentId: row.agent_id,
    taskId: row.task_id,
    sessionId: row.session_id,
    question: row.question,
    escalationId: row.escalation_id,
    reason: row.reason,
    status: row.status,
    answer: row.answer,
    resumedTaskId: row.resumed_task_id,
    shelvedAt: row.shelved_at,
    answeredAt: row.answered_at,
    settledAt: row.settled_at,
  };
}
