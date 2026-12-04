import type {
  FindingAct,
  FindingActInput,
  FindingCheck,
  FindingFiling,
  FindingFilingInput,
  FindingTrip,
} from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/25-insights.md#acting-on-a-finding

export class FindingStore {
  constructor(private readonly ctx: StoreContext) {}

  recordAct(input: FindingActInput): FindingAct {
    const actedAt = this.ctx.now();
    this.ctx
      .prep(`INSERT INTO findings (subject, checks, sentence, action, acted_at) VALUES (?, ?, ?, ?, ?)`)
      .run(input.subject, JSON.stringify(input.checks), input.sentence, input.action, actedAt);
    return { ...input, actedAt };
  }

  /** The latest act on each subject. */
  latestActs(): Map<string, FindingAct> {
    const rows = this.ctx
      .prep(`SELECT subject, checks, sentence, action, acted_at FROM findings ORDER BY acted_at ASC, id ASC`)
      .all() as Row[];
    return new Map(rows.map((row) => [row.subject, hydrate(row)]));
  }

  recordFiling(input: FindingFilingInput): FindingFiling {
    const filedAt = this.ctx.now();
    const { id } = this.ctx
      .prep(`INSERT INTO finding_filings (filer, subject, why, actions, filed_at) VALUES (?, ?, ?, ?, ?) RETURNING id`)
      .get(input.filer, input.subject, input.why, JSON.stringify(input.actions), filedAt) as { id: number };
    return { ...input, id, filedAt };
  }

  /** Every filing since `since`, oldest first. */
  filingsSince(since: string): FindingFiling[] {
    const rows = this.ctx
      .prep(`SELECT * FROM finding_filings WHERE filed_at >= ? ORDER BY filed_at ASC, id ASC`)
      .all(since) as FilingRow[];
    return rows.map((row) => ({
      id: row.id,
      filer: row.filer,
      subject: row.subject,
      why: row.why,
      actions: JSON.parse(row.actions) as string[],
      filedAt: row.filed_at,
    }));
  }

  /** The trips not yet cleared. */
  openTrips(): FindingTrip[] {
    const rows = this.ctx
      .prep(`SELECT * FROM finding_trips WHERE cleared_at IS NULL ORDER BY id ASC`)
      .all() as TripRow[];
    return rows.map((row) => ({
      id: row.id,
      subject: row.subject,
      check: row.check_key as FindingCheck,
      owner: row.owner,
      trippedAt: row.tripped_at,
      clearedAt: row.cleared_at,
    }));
  }

  /** Opens a trip for a subject and check, or null where one is open already. */
  openTrip(subject: string, check: FindingCheck, owner: number | null): number | null {
    const row = this.ctx
      .prep(
        `INSERT INTO finding_trips (subject, check_key, owner, tripped_at) VALUES (?, ?, ?, ?)
         ON CONFLICT DO NOTHING RETURNING id`,
      )
      .get(subject, check, owner, this.ctx.now()) as { id: number } | undefined;
    return row?.id ?? null;
  }

  clearTrip(id: number): void {
    this.ctx.prep(`UPDATE finding_trips SET cleared_at = ? WHERE id = ?`).run(this.ctx.now(), id);
  }
}

interface FilingRow {
  id: number;
  filer: number;
  subject: string;
  why: string;
  actions: string;
  filed_at: string;
}

interface TripRow {
  id: number;
  subject: string;
  check_key: string;
  owner: number | null;
  tripped_at: string;
  cleared_at: string | null;
}

interface Row {
  subject: string;
  checks: string;
  sentence: string;
  action: string;
  acted_at: string;
}

function hydrate(row: Row): FindingAct {
  return {
    subject: row.subject,
    checks: JSON.parse(row.checks) as FindingAct['checks'],
    sentence: row.sentence,
    action: row.action,
    actedAt: row.acted_at,
  };
}
