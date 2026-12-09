import type { QuestionAnswer, QuestionQuote, ReadQuestion, ReadSpec } from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/26-source-reads.md#questions

interface QuestionRow {
  id: number;
  owner: number;
  standing_id: number | null;
  question: string;
  reason: string;
  spec: string;
  run_id: number | null;
  status: ReadQuestion['status'];
  answer: QuestionAnswer | null;
  quotes: string;
  why: string | null;
  from_record: number;
  asked_at: string;
  answered_at: string | null;
}

function questionFrom(row: QuestionRow): ReadQuestion {
  return {
    id: row.id,
    owner: row.owner,
    standing: row.standing_id,
    question: row.question,
    reason: row.reason,
    spec: JSON.parse(row.spec) as ReadSpec,
    runId: row.run_id,
    status: row.status,
    answer: row.answer,
    quotes: JSON.parse(row.quotes) as QuestionQuote[],
    why: row.why,
    fromRecord: row.from_record === 1,
    askedAt: row.asked_at,
    answeredAt: row.answered_at,
  };
}

export class ReadQuestionStore {
  constructor(private readonly ctx: StoreContext) {}

  open(input: {
    owner: number;
    standing: number | null;
    question: string;
    reason: string;
    spec: ReadSpec;
  }): ReadQuestion {
    const row = this.ctx
      .prep(
        `INSERT INTO read_questions (owner, standing_id, question, reason, spec, asked_at)
         VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(
        input.owner,
        input.standing,
        input.question,
        input.reason,
        JSON.stringify(input.spec),
        this.ctx.now(),
      ) as QuestionRow;
    return questionFrom(row);
  }

  get(id: number): ReadQuestion | null {
    const row = this.ctx.prep(`SELECT * FROM read_questions WHERE id = ?`).get(id) as QuestionRow | undefined;
    return row === undefined ? null : questionFrom(row);
  }

  /** The newest `yes` or `no` to the same question over the same items; an `unknown` is never reused. */
  answeredBefore(itemsKey: string): ReadQuestion | null {
    const row = this.ctx
      .prep(
        `SELECT * FROM read_questions WHERE items_key = ? AND status = 'answered' AND answer IN ('yes', 'no')
         ORDER BY id DESC LIMIT 1`,
      )
      .get(itemsKey) as QuestionRow | undefined;
    return row === undefined ? null : questionFrom(row);
  }

  answer(
    id: number,
    input: {
      runId: number | null;
      itemsKey: string | null;
      answer: QuestionAnswer;
      quotes: QuestionQuote[];
      why: string;
      fromRecord: boolean;
    },
  ): ReadQuestion | null {
    const row = this.ctx
      .prep(
        `UPDATE read_questions SET run_id = ?, items_key = ?, status = 'answered', answer = ?, quotes = ?, why = ?,
           from_record = ?, answered_at = ? WHERE id = ? RETURNING *`,
      )
      .get(
        input.runId,
        input.itemsKey,
        input.answer,
        JSON.stringify(input.quotes),
        input.why,
        input.fromRecord ? 1 : 0,
        this.ctx.now(),
        id,
      ) as QuestionRow | undefined;
    return row === undefined ? null : questionFrom(row);
  }

  /** Newest first; with `owner`, only that supervisor's. */
  recent(limit: number, owner: number | null = null): ReadQuestion[] {
    const rows =
      owner === null
        ? this.ctx.prep(`SELECT * FROM read_questions ORDER BY id DESC LIMIT ?`).all(limit)
        : this.ctx.prep(`SELECT * FROM read_questions WHERE owner = ? ORDER BY id DESC LIMIT ?`).all(owner, limit);
    return (rows as QuestionRow[]).map(questionFrom);
  }

  /** Questions still waiting on their turn, oldest first; a restart answers them again. */
  asking(): ReadQuestion[] {
    return (
      this.ctx.prep(`SELECT * FROM read_questions WHERE status = 'asking' ORDER BY id ASC`).all() as QuestionRow[]
    ).map(questionFrom);
  }
}
