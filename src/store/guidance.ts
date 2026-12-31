import type { Basis, Guidance, GuidanceKind } from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/guidance.md#the-record

interface GuidanceRow {
  id: number;
  by_key: number;
  by_name: string;
  goal: number;
  kind: GuidanceKind;
  asked: string | null;
  said: string;
  basis: string;
  agent_id: string | null;
  at: string;
  correction: string | null;
  corrected_at: string | null;
}

function fromRow(r: GuidanceRow): Guidance {
  return {
    id: r.id,
    by: r.by_key,
    byName: r.by_name,
    goal: r.goal,
    kind: r.kind,
    asked: r.asked,
    said: r.said,
    basis: JSON.parse(r.basis) as Basis[],
    agentId: r.agent_id,
    at: r.at,
    correction: r.correction,
    correctedAt: r.corrected_at,
  };
}

export class GuidanceStore {
  constructor(private readonly ctx: StoreContext) {}

  record(input: Omit<Guidance, 'id' | 'at' | 'correction' | 'correctedAt'>): Guidance {
    const row = this.ctx
      .prep(
        `INSERT INTO supervisor_guidance (by_key, by_name, goal, kind, asked, said, basis, agent_id, at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(
        input.by,
        input.byName,
        input.goal,
        input.kind,
        input.asked,
        input.said,
        JSON.stringify(input.basis),
        input.agentId,
        this.ctx.now(),
      ) as GuidanceRow;
    return fromRow(row);
  }

  get(id: number): Guidance | null {
    const row = this.ctx.prep(`SELECT * FROM supervisor_guidance WHERE id = ?`).get(id) as GuidanceRow | undefined;
    return row === undefined ? null : fromRow(row);
  }

  /** Newest first. */
  recent(limit: number): Guidance[] {
    return (
      this.ctx.prep(`SELECT * FROM supervisor_guidance ORDER BY id DESC LIMIT ?`).all(limit) as GuidanceRow[]
    ).map(fromRow);
  }

  /** Newest first. */
  ofGoal(goal: number, limit: number): Guidance[] {
    return (
      this.ctx
        .prep(`SELECT * FROM supervisor_guidance WHERE goal = ? ORDER BY id DESC LIMIT ?`)
        .all(goal, limit) as GuidanceRow[]
    ).map(fromRow);
  }

  /** How often supervisors have released a goal agents concluded blocked. */
  releasesOf(goal: number): number {
    const row = this.ctx
      .prep(`SELECT COUNT(*) AS n FROM supervisor_guidance WHERE goal = ? AND kind = 'release'`)
      .get(goal) as { n: number };
    return row.n;
  }

  correct(id: number, correction: string): Guidance | null {
    this.ctx
      .prep(`UPDATE supervisor_guidance SET correction = ?, corrected_at = ? WHERE id = ?`)
      .run(correction, this.ctx.now(), id);
    return this.get(id);
  }
}
