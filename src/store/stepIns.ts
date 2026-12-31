import type { StepIn, StepInFixHow, StepInKind } from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/step-ins.md#the-record

interface StepInRow {
  id: number;
  owner: number;
  goal: number | null;
  kind: StepInKind;
  subject: string;
  asked: string | null;
  said: string;
  at: string;
  fix_how: StepInFixHow | null;
  fix_line: string | null;
  fixed_at: string | null;
}

function fromRow(r: StepInRow): StepIn {
  return {
    id: r.id,
    owner: r.owner,
    goal: r.goal,
    kind: r.kind,
    subject: r.subject,
    asked: r.asked,
    said: r.said,
    at: r.at,
    fix: r.fix_how === null ? null : { how: r.fix_how, line: r.fix_line ?? '', at: r.fixed_at ?? r.at },
  };
}

export class StepInStore {
  constructor(private readonly ctx: StoreContext) {}

  /** Once per subject: a second record of the same one changes nothing. */
  record(input: Omit<StepIn, 'id' | 'at' | 'fix'>): void {
    this.ctx
      .prep(
        `INSERT INTO step_ins (owner, goal, kind, subject, asked, said, at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(subject) DO NOTHING`,
      )
      .run(input.owner, input.goal, input.kind, input.subject, input.asked, input.said, this.ctx.now());
  }

  get(id: number): StepIn | null {
    const row = this.ctx.prep(`SELECT * FROM step_ins WHERE id = ?`).get(id) as StepInRow | undefined;
    return row === undefined ? null : fromRow(row);
  }

  /** Newest first. */
  since(since: string): StepIn[] {
    return (
      this.ctx.prep(`SELECT * FROM step_ins WHERE at >= ? ORDER BY at DESC, id DESC`).all(since) as StepInRow[]
    ).map(fromRow);
  }

  /** Newest first. */
  ofOwner(owner: number, since: string): StepIn[] {
    return (
      this.ctx
        .prep(`SELECT * FROM step_ins WHERE owner = ? AND at >= ? ORDER BY at DESC, id DESC`)
        .all(owner, since) as StepInRow[]
    ).map(fromRow);
  }

  fix(id: number, fix: { how: StepInFixHow; line: string } | null): void {
    this.ctx
      .prep(`UPDATE step_ins SET fix_how = ?, fix_line = ?, fixed_at = ? WHERE id = ?`)
      .run(fix?.how ?? null, fix?.line ?? null, fix === null ? null : this.ctx.now(), id);
  }
}
