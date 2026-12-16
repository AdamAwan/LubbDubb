import type { ReviewDecision } from '../types.js';
import type { StoreContext } from './context.js';
import { reviewDecisionFrom, type ReviewDecisionRow } from './rows/supervisor.js';

// → docs/spec/review-across-parts.md#deciding

export class ReviewDecisionStore {
  constructor(private readonly ctx: StoreContext) {}

  record(input: { goal: number; decisions: string; covers: readonly string[]; reason: string }): ReviewDecision {
    const decidedAt = this.ctx.now();
    const result = this.ctx
      .prep(`INSERT INTO review_decisions (goal, decisions, covers, reason, decided_at) VALUES (?,?,?,?,?)`)
      .run(input.goal, input.decisions, JSON.stringify(input.covers), input.reason, decidedAt);
    return { id: Number(result.lastInsertRowid), ...input, covers: [...input.covers], decidedAt };
  }

  newest(goal: number): ReviewDecision | null {
    const row = this.ctx.prep(`SELECT * FROM review_decisions WHERE goal=? ORDER BY id DESC LIMIT 1`).get(goal) as
      ReviewDecisionRow | undefined;
    return row === undefined ? null : reviewDecisionFrom(row);
  }

  list(): ReviewDecision[] {
    const rows = this.ctx.prep(`SELECT * FROM review_decisions ORDER BY id ASC`).all() as ReviewDecisionRow[];
    return rows.map(reviewDecisionFrom);
  }
}
