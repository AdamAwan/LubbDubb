import type { AutonomyPass, GoalKind, SignOff, SwitchBy, SwitchChange, SwitchState } from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/autonomy.md#the-record

type Mark = 'spot_checked' | 'spot_check_raised';

interface SwitchRow {
  id: number;
  kind: string;
  sign_off: string;
  state: string;
  by: string;
  reason: string | null;
  at: string;
}

interface PassRow {
  id: number;
  kind: string;
  sign_off: string;
  goal: number;
  ref: string;
  note: string;
  at: string;
  sent_back_at: string | null;
}

export class AutonomyStore {
  constructor(private readonly ctx: StoreContext) {}

  recordSwitch(input: {
    kind: GoalKind;
    signOff: SignOff;
    state: SwitchState;
    by: SwitchBy;
    reason: string | null;
  }): SwitchChange {
    const row = this.ctx
      .prep(
        `INSERT INTO autonomy_switches (kind, sign_off, state, by, reason, at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(input.kind, input.signOff, input.state, input.by, input.reason, this.ctx.now()) as SwitchRow;
    return switchFrom(row);
  }

  /** The switch's newest change; null where it was never turned. */
  currentSwitch(kind: GoalKind, signOff: SignOff): SwitchChange | null {
    const row = this.ctx
      .prep(`SELECT * FROM autonomy_switches WHERE kind = ? AND sign_off = ? ORDER BY id DESC LIMIT 1`)
      .get(kind, signOff) as SwitchRow | undefined;
    return row === undefined ? null : switchFrom(row);
  }

  listSwitchChanges(): SwitchChange[] {
    const rows = this.ctx.prep(`SELECT * FROM autonomy_switches ORDER BY id ASC`).all() as SwitchRow[];
    return rows.map(switchFrom);
  }

  /** Null where the ref already has its pass. */
  recordPass(input: Omit<AutonomyPass, 'id' | 'at' | 'sentBackAt'>): AutonomyPass | null {
    const row = this.ctx
      .prep(
        `INSERT OR IGNORE INTO autonomy_passes (kind, sign_off, goal, ref, note, at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(input.kind, input.signOff, input.goal, input.ref, input.note, this.ctx.now()) as PassRow | undefined;
    return row === undefined ? null : passFrom(row);
  }

  getPass(id: number): AutonomyPass | null {
    const row = this.ctx.prep(`SELECT * FROM autonomy_passes WHERE id = ?`).get(id) as PassRow | undefined;
    return row === undefined ? null : passFrom(row);
  }

  /** Newest first; every pass where `since` is null. */
  listPassesSince(since: string | null): AutonomyPass[] {
    const rows = this.ctx
      .prep(`SELECT * FROM autonomy_passes WHERE at > ? ORDER BY at DESC, id DESC`)
      .all(since ?? '') as PassRow[];
    return rows.map(passFrom);
  }

  /** Every pass's ref that names a human task: the verdicts let through. */
  humanTaskPassRefs(): string[] {
    const rows = this.ctx.prep(`SELECT ref FROM autonomy_passes WHERE ref LIKE 'human_task:%'`).all() as {
      ref: string;
    }[];
    return rows.map((r) => r.ref);
  }

  markSentBack(id: number): AutonomyPass | null {
    const changed = this.ctx
      .prep(`UPDATE autonomy_passes SET sent_back_at = ? WHERE id = ? AND sent_back_at IS NULL`)
      .run(this.ctx.now(), id).changes;
    return changed === 0 ? null : this.getPass(id);
  }

  mark(name: Mark, at?: string): void {
    this.ctx
      .prep(`INSERT INTO autonomy_marks (name, at) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET at = excluded.at`)
      .run(name, at ?? this.ctx.now());
  }

  markAt(name: Mark): string | null {
    const row = this.ctx.prep(`SELECT at FROM autonomy_marks WHERE name = ?`).get(name) as { at: string } | undefined;
    return row?.at ?? null;
  }
}

function switchFrom(row: SwitchRow): SwitchChange {
  return {
    id: row.id,
    kind: row.kind as GoalKind,
    signOff: row.sign_off as SignOff,
    state: row.state as SwitchState,
    by: row.by as SwitchBy,
    reason: row.reason,
    at: row.at,
  };
}

function passFrom(row: PassRow): AutonomyPass {
  return {
    id: row.id,
    kind: row.kind as GoalKind,
    signOff: row.sign_off as SignOff,
    goal: row.goal,
    ref: row.ref,
    note: row.note,
    at: row.at,
    sentBackAt: row.sent_back_at,
  };
}
