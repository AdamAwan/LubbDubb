import type {
  BeforeAfterCheck,
  BeforeAfterCheckInput,
  BeforeAfterStatus,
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

  openCheck(input: BeforeAfterCheckInput): BeforeAfterCheck {
    const row = this.ctx
      .prep(
        `INSERT INTO finding_checks (subject, checks, check_key, action, action_label, owner, before_value, started_at, ends_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(
        input.subject,
        JSON.stringify(input.checks),
        input.check,
        input.action,
        input.actionLabel,
        input.owner,
        input.before,
        input.startedAt,
        input.endsAt,
      ) as CheckRow;
    return hydrateCheck(row);
  }

  /** The latest check on each subject. */
  latestChecks(): BeforeAfterCheck[] {
    const rows = this.ctx
      .prep(
        `SELECT * FROM finding_checks c WHERE id = (
           SELECT id FROM finding_checks d WHERE d.subject = c.subject ORDER BY started_at DESC, id DESC LIMIT 1
         ) ORDER BY started_at ASC, id ASC`,
      )
      .all() as CheckRow[];
    return rows.map(hydrateCheck);
  }

  /** Open checks whose fortnight has ended by `at`. */
  dueChecks(at: string): BeforeAfterCheck[] {
    const rows = this.ctx
      .prep(`SELECT * FROM finding_checks WHERE status = 'open' AND ends_at <= ? ORDER BY id ASC`)
      .all(at) as CheckRow[];
    return rows.map(hydrateCheck);
  }

  closeCheck(id: number, status: Exclude<BeforeAfterStatus, 'open'>, after: number): void {
    this.ctx
      .prep(`UPDATE finding_checks SET status = ?, after_value = ?, closed_at = ? WHERE id = ? AND status = 'open'`)
      .run(status, after, this.ctx.now(), id);
  }

  noteCheck(id: number, note: string): void {
    this.ctx.prep(`UPDATE finding_checks SET note = ? WHERE id = ? AND note IS NULL`).run(note, id);
  }
}

interface CheckRow {
  id: number;
  subject: string;
  checks: string;
  check_key: string;
  action: string;
  action_label: string;
  owner: number | null;
  before_value: number;
  started_at: string;
  ends_at: string;
  status: string;
  closed_at: string | null;
  after_value: number | null;
  note: string | null;
}

function hydrateCheck(row: CheckRow): BeforeAfterCheck {
  return {
    id: row.id,
    subject: row.subject,
    checks: JSON.parse(row.checks) as FindingCheck[],
    check: row.check_key as FindingCheck,
    action: row.action,
    actionLabel: row.action_label,
    owner: row.owner,
    before: row.before_value,
    startedAt: row.started_at,
    endsAt: row.ends_at,
    status: row.status as BeforeAfterStatus,
    closedAt: row.closed_at,
    after: row.after_value,
    note: row.note,
  };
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
