import type { SendBack, SendBackInput, SendBackKind } from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/insights.md#send-backs

export class SendBackStore {
  constructor(private readonly ctx: StoreContext) {}

  record(input: SendBackInput): boolean {
    return (
      this.ctx
        .prep(`INSERT OR IGNORE INTO send_backs (goal, at, kind, ref, detail) VALUES (?, ?, ?, ?, ?)`)
        .run(input.goal, input.at ?? this.ctx.now(), input.kind, input.ref, input.detail).changes > 0
    );
  }

  list(): SendBack[] {
    const rows = this.ctx
      .prep(`SELECT id, goal, at, kind, ref, detail FROM send_backs ORDER BY at ASC, id ASC`)
      .all() as Row[];
    return rows.map(hydrate);
  }

  /** At or after `since`, oldest first. */
  listSince(since: string): SendBack[] {
    const rows = this.ctx
      .prep(`SELECT id, goal, at, kind, ref, detail FROM send_backs WHERE at >= ? ORDER BY at ASC, id ASC`)
      .all(since) as Row[];
    return rows.map(hydrate);
  }

  get(id: number): SendBack | null {
    const row = this.ctx.prep(`SELECT id, goal, at, kind, ref, detail FROM send_backs WHERE id = ?`).get(id) as
      Row | undefined;
    return row === undefined ? null : hydrate(row);
  }

  listForGoal(goal: number): SendBack[] {
    const rows = this.ctx
      .prep(`SELECT id, goal, at, kind, ref, detail FROM send_backs WHERE goal = ? ORDER BY at ASC, id ASC`)
      .all(goal) as Row[];
    return rows.map(hydrate);
  }
}

interface Row {
  id: number;
  goal: number;
  at: string;
  kind: string;
  ref: string;
  detail: string | null;
}

function hydrate(row: Row): SendBack {
  return { id: row.id, goal: row.goal, at: row.at, kind: row.kind as SendBackKind, ref: row.ref, detail: row.detail };
}
