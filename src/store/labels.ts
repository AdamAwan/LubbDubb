import type { Label, LabelProposal, LabelQuestion, LabelStatus, LabelUse, LabelUseInput } from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/25-insights.md#labels

const FOLD_DEPTH = 16;

export class LabelStore {
  constructor(private readonly ctx: StoreContext) {}

  /** The labels stored for a question: proposals and the overseer's decisions on them. */
  stored(question: LabelQuestion): Label[] {
    const rows = this.ctx
      .prep(`SELECT * FROM labels WHERE question = ? ORDER BY proposed_at ASC, name ASC`)
      .all(question) as Row[];
    return rows.map(hydrate);
  }

  get(question: LabelQuestion, name: string): Label | null {
    const row = this.ctx.prep(`SELECT * FROM labels WHERE question = ? AND name = ?`).get(question, name) as
      Row | undefined;
    return row === undefined ? null : hydrate(row);
  }

  propose(p: LabelProposal): Label {
    const at = this.ctx.now();
    this.ctx
      .prep(
        `INSERT INTO labels (question, name, status, folds_into, line, proposed_by, proposed_at)
         VALUES (?, ?, 'provisional', ?, ?, ?, ?)`,
      )
      .run(p.question, p.name, p.foldsInto, p.line, p.by, at);
    return this.get(p.question, p.name)!;
  }

  /** A provisional label joins the list; false where it is not provisional. */
  approve(question: LabelQuestion, name: string): boolean {
    return (
      this.ctx
        .prep(
          `UPDATE labels SET status = 'approved', decided_at = ? WHERE question = ? AND name = ? AND status = 'provisional'`,
        )
        .run(this.ctx.now(), question, name).changes > 0
    );
  }

  /** Rejects a label and relabels every use of it to `into`; the number relabelled. */
  reject(question: LabelQuestion, name: string, into: string): number {
    return this.ctx.db.transaction(() => {
      const at = this.ctx.now();
      this.ctx
        .prep(
          `INSERT INTO labels (question, name, status, folds_into, decided_at) VALUES (?, ?, 'rejected', ?, ?)
           ON CONFLICT(question, name) DO UPDATE SET status = 'rejected', folds_into = excluded.folds_into,
             decided_at = excluded.decided_at`,
        )
        .run(question, name, into, at);
      return this.ctx.prep(`UPDATE label_uses SET label = ? WHERE question = ? AND label = ?`).run(into, question, name)
        .changes;
    })();
  }

  /** Records a decision's label, replacing an earlier one on the same subject; a rejected label lands where it folded. */
  use(input: LabelUseInput): LabelUse {
    const label = this.folded(input.question, input.label);
    const at = this.ctx.now();
    this.ctx
      .prep(
        `INSERT INTO label_uses (question, label, line, goal, subject, at, by) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(question, subject) DO UPDATE SET label = excluded.label, line = excluded.line,
           goal = excluded.goal, at = excluded.at, by = excluded.by`,
      )
      .run(input.question, label, input.line, input.goal, input.subject, at, input.by);
    return { ...input, label, at };
  }

  /** Removes a subject's use for one question, where it has one. */
  dropUse(question: LabelQuestion, subject: string): void {
    this.ctx.prep(`DELETE FROM label_uses WHERE question = ? AND subject = ?`).run(question, subject);
  }

  useOf(question: LabelQuestion, subject: string): LabelUse | null {
    const row = this.ctx.prep(`SELECT * FROM label_uses WHERE question = ? AND subject = ?`).get(question, subject) as
      UseRow | undefined;
    return row === undefined ? null : hydrateUse(row);
  }

  usesSince(since: string): LabelUse[] {
    const rows = this.ctx.prep(`SELECT * FROM label_uses WHERE at >= ? ORDER BY at ASC, id ASC`).all(since) as UseRow[];
    return rows.map(hydrateUse);
  }

  /** Per label of a question, how often it was used and when last. */
  tally(question: LabelQuestion): Map<string, { uses: number; lastAt: string }> {
    const rows = this.ctx
      .prep(`SELECT label, COUNT(*) AS uses, MAX(at) AS last_at FROM label_uses WHERE question = ? GROUP BY label`)
      .all(question) as { label: string; uses: number; last_at: string }[];
    return new Map(rows.map((r) => [r.label, { uses: r.uses, lastAt: r.last_at }]));
  }

  private folded(question: LabelQuestion, name: string): string {
    let label = name;
    for (let i = 0; i < FOLD_DEPTH; i++) {
      const row = this.get(question, label);
      if (row?.status !== 'rejected' || row.foldsInto === null) return label;
      label = row.foldsInto;
    }
    return label;
  }
}

interface Row {
  question: string;
  name: string;
  status: string;
  folds_into: string | null;
  line: string | null;
  proposed_by: string | null;
  proposed_at: string | null;
  decided_at: string | null;
}

interface UseRow {
  question: string;
  label: string;
  line: string;
  goal: number | null;
  subject: string;
  at: string;
  by: string;
}

function hydrate(row: Row): Label {
  return {
    question: row.question as LabelQuestion,
    name: row.name,
    status: row.status as LabelStatus,
    foldsInto: row.folds_into,
    line: row.line,
    proposedBy: row.proposed_by,
    proposedAt: row.proposed_at,
    decidedAt: row.decided_at,
  };
}

function hydrateUse(row: UseRow): LabelUse {
  return {
    question: row.question as LabelQuestion,
    label: row.label,
    line: row.line,
    goal: row.goal,
    subject: row.subject,
    at: row.at,
    by: row.by,
  };
}
