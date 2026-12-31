import { nanoid } from 'nanoid';
import type { IssueInstruction } from '../types.js';
import type { StoreContext } from './context.js';
import type { ColumnMigrations } from './migrate.js';

// → docs/spec/store.md

export const INSTRUCTION_COLUMNS: ColumnMigrations = { issue_instructions: { author: 'TEXT' } };

export class InstructionStore {
  constructor(private readonly ctx: StoreContext) {}

  addIssueInstruction(input: { originRef: string; text: string; by?: string }): IssueInstruction {
    const row: IssueInstruction = {
      id: `ins_${nanoid(10)}`,
      originRef: input.originRef,
      text: input.text,
      by: input.by ?? null,
      createdAt: this.ctx.now(),
      settledAt: null,
    };
    this.ctx
      .prep(
        `INSERT INTO issue_instructions (id, origin_ref, text, author, created_at, settled_at)
         VALUES (@id, @originRef, @text, @by, @createdAt, @settledAt)`,
      )
      .run(row);
    return row;
  }

  listStandingInstructions(originRef: string): IssueInstruction[] {
    const rows = this.ctx
      .prep(
        `SELECT * FROM issue_instructions WHERE origin_ref=? AND settled_at IS NULL
         ORDER BY created_at ASC, rowid ASC`,
      )
      .all(originRef) as InstructionRow[];
    return rows.map(toInstruction);
  }

  listAllStandingInstructions(): IssueInstruction[] {
    const rows = this.ctx
      .prep(`SELECT * FROM issue_instructions WHERE settled_at IS NULL ORDER BY created_at ASC, rowid ASC`)
      .all() as InstructionRow[];
    return rows.map(toInstruction);
  }

  settleInstructions(originRef: string): number {
    const at = this.ctx.now();
    const result = this.ctx
      .prep(`UPDATE issue_instructions SET settled_at=? WHERE origin_ref=? AND settled_at IS NULL`)
      .run(at, originRef);
    return result.changes;
  }

  withdrawInstruction(id: string): boolean {
    const result = this.ctx
      .prep(`UPDATE issue_instructions SET settled_at=? WHERE id=? AND settled_at IS NULL`)
      .run(this.ctx.now(), id);
    return result.changes > 0;
  }
}

interface InstructionRow {
  id: string;
  origin_ref: string;
  text: string;
  author: string | null;
  created_at: string;
  settled_at: string | null;
}

function toInstruction(row: InstructionRow): IssueInstruction {
  return {
    id: row.id,
    originRef: row.origin_ref,
    text: row.text,
    by: row.author,
    createdAt: row.created_at,
    settledAt: row.settled_at,
  };
}
