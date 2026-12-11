import { nanoid } from 'nanoid';
import type {
  DescriptionAwaitingCheck,
  DescriptionChannel,
  DescriptionFinding,
  DescriptionQuestion,
  PrDescriptionDraft,
  PrDescriptionVersion,
} from '../types.js';
import { issueOriginRef } from '../issueOrigins.js';
import { composeDescribedBody } from '../pr/prDescription.js';
import type { ColumnMigrations } from './migrate.js';
import type { StoreContext } from './context.js';

// → docs/spec/pull-request-descriptions.md#the-operator-writes-the-description
// → docs/spec/pull-request-descriptions.md

/**
 * `pushed_at` is when the version reached the pull request it describes. Null means
 * the provider has not been told about it, so every row from before this column
 * existed reads as unpushed — and needs no backfill only because `unpushedDescriptions`
 * joins `pr_description_bodies`, which nothing before this change ever wrote. That
 * join is what keeps an upgrade from rewriting the body of every pull request the
 * deployment has ever opened; it is not an incidental one.
 *
 * `pr_number` is which pull request of the part a version was written for, null for
 * the part's current one — which is what every row from before the column was, and why
 * it needs no backfill against this directory's usual rule.
 * → docs/spec/pull-request-descriptions.md#no-backfill
 */
export const PR_DESCRIPTION_COLUMNS: ColumnMigrations = {
  pr_descriptions: {
    pushed_at: 'TEXT',
    pr_number: 'INTEGER',
    dismissed_at: 'TEXT',
    written_via: "TEXT NOT NULL DEFAULT 'cockpit'",
    pr_closed_at: 'TEXT',
  },
  pr_description_drafts: {
    pr_closed_at: 'TEXT',
  },
};

/**
 * The four questions, in the order they are asked and the order every reading of
 * them renders. Exported because the routes, the desktop tool and the aggregate all
 * iterate it, and four spellings of one order is how a mark comes to be filed under
 * the wrong question.
 */
export const DESCRIPTION_QUESTIONS = [
  'asked-for',
  'undone',
  'missing',
  'reach',
] as const satisfies readonly DescriptionQuestion[];

/**
 * In scope for the part's current pull request: written for it, or for no pull request
 * yet. Spliced into a query that LEFT JOINs `pr_description_bodies` as `b` — the left
 * join and that spelling of the alias are the helper's contract, and the first clause
 * is what keeps a part with no body row readable.
 * → docs/spec/pull-request-descriptions.md#which-pull-request-a-version-is-for
 */
function inScope(alias: string): string {
  return `(b.pr_number IS NULL OR ${alias}.pr_number IS NULL OR ${alias}.pr_number = b.pr_number)`;
}

/**
 * The newest in-scope version of the part named by `ref`, correlating out to the same
 * `b`. Comparing a row's `version` to it needs no `inScope` of its own: `UNIQUE
 * (origin_ref, version)` means the row holding that version is the in-scope one.
 */
function newestInScope(ref: string): string {
  return `(SELECT MAX(x.version) FROM pr_descriptions x WHERE x.origin_ref = ${ref} AND ${inScope('x')})`;
}

/**
 * `pr_descriptions`. Append-only in what it says: an edit is a new version pointing at
 * the one it supersedes, and no text is ever rewritten. Two `UPDATE`s qualify that —
 * a check's marks onto the version it read, and `recordPrBody` pinning versions to the
 * pull request coming off record.
 */
export class PrDescriptionStore {
  constructor(private readonly ctx: StoreContext) {}

  /**
   * Appends a version, stamped with the pull request the part has open now. `version`
   * counts the part's whole chain because the unique index is over the part;
   * `supersedes` points at the newest version for *this* pull request, so it is null
   * for the first of each. Both are taken inside the write, so two presses cannot mint
   * the same number. → docs/spec/pull-request-descriptions.md#the-chain
   */
  appendDescription(input: {
    originRef: string;
    text: string;
    author: string | null;
    via?: DescriptionChannel;
  }): PrDescriptionVersion {
    const write = this.ctx.db.transaction((): PrDescriptionVersion => {
      const standing = this.currentDescription(input.originRef);
      const prNumber = this.openPrNumber(input.originRef);
      const highest = this.ctx
        .prep(`SELECT MAX(version) AS version FROM pr_descriptions WHERE origin_ref=?`)
        .get(input.originRef) as { version: number | null };
      const version: PrDescriptionVersion = {
        id: `desc_${nanoid(10)}`,
        originRef: input.originRef,
        version: (highest.version ?? 0) + 1,
        supersedes: standing?.id ?? null,
        text: input.text,
        author: input.author,
        authoredAt: this.ctx.now(),
        via: input.via ?? 'cockpit',
        checkedAt: null,
        findings: [],
        dismissedAt: null,
      };
      this.ctx
        .prep(
          `INSERT INTO pr_descriptions
             (id, origin_ref, pr_number, version, supersedes, text, author, authored_at, written_via)
           VALUES (@id, @originRef, @prNumber, @version, @supersedes, @text, @author, @authoredAt, @via)`,
        )
        .run({
          id: version.id,
          originRef: version.originRef,
          prNumber,
          version: version.version,
          supersedes: version.supersedes,
          text: version.text,
          author: version.author,
          authoredAt: version.authoredAt,
          via: version.via,
        });
      return version;
    });
    return write();
  }

  /**
   * The newest version written for the pull request the part has open now, or null
   * for a part nobody has described it on.
   */
  currentDescription(originRef: string): PrDescriptionVersion | null {
    const row = this.ctx
      .prep(
        `SELECT d.* FROM pr_descriptions d
           LEFT JOIN pr_description_bodies b ON b.origin_ref = d.origin_ref
          WHERE d.origin_ref=? AND ${inScope('d')}
          ORDER BY d.version DESC LIMIT 1`,
      )
      .get(originRef) as DescriptionRow | undefined;
    return row ? this.toVersion(row) : null;
  }

  /** The pull request the part has open on record, or null where it has none. */
  private openPrNumber(originRef: string): number | null {
    const row = this.ctx.prep(`SELECT pr_number FROM pr_description_bodies WHERE origin_ref=?`).get(originRef) as
      { pr_number: number } | undefined;
    return row?.pr_number ?? null;
  }

  /** When each part's first version was written: a person describing it themselves. → docs/spec/34-usage-metrics.md */
  listFirstDescriptionsSince(since: string): string[] {
    const rows = this.ctx
      .prep(
        `SELECT authored_at FROM pr_descriptions
          WHERE supersedes IS NULL AND authored_at >= ? ORDER BY authored_at ASC`,
      )
      .all(since) as { authored_at: string }[];
    return rows.map((r) => r.authored_at);
  }

  /** When each part's first version was written, by part. → docs/spec/insights.md#where-the-time-goes */
  firstDescribed(): Map<string, number> {
    const rows = this.ctx
      .prep(`SELECT origin_ref, MIN(authored_at) AS at FROM pr_descriptions GROUP BY origin_ref`)
      .all() as { origin_ref: string; at: string }[];
    return new Map(rows.map((r) => [r.origin_ref, Date.parse(r.at)]));
  }

  /** When each agent's draft was taken for a part a person never described. → docs/spec/34-usage-metrics.md#who-decided */
  listTakenDraftsSince(since: string): string[] {
    const rows = this.ctx
      .prep(
        `SELECT h.handed_at FROM pr_description_drafts h
           LEFT JOIN pr_description_bodies b ON b.origin_ref = h.origin_ref
          WHERE h.handed_at >= ?
            AND NOT EXISTS (
              SELECT 1 FROM pr_descriptions d WHERE d.origin_ref = h.origin_ref AND ${inScope('d')}
            )`,
      )
      .all(since) as { handed_at: string }[];
    return rows.map((r) => r.handed_at);
  }

  /**
   * The chain for the pull request the part has open now, oldest first. What the
   * part's panel draws behind the current one — and empty for a part whose new pull
   * request nobody has described, because an earlier pull request's text is not a
   * history of this one.
   */
  listDescriptionVersions(originRef: string): PrDescriptionVersion[] {
    const rows = this.ctx
      .prep(
        `SELECT d.* FROM pr_descriptions d
           LEFT JOIN pr_description_bodies b ON b.origin_ref = d.origin_ref
          WHERE d.origin_ref=? AND ${inScope('d')}
          ORDER BY d.version ASC`,
      )
      .all(originRef) as DescriptionRow[];
    return rows.map((r) => this.toVersion(r));
  }

  /**
   * The newest version of every part of one goal, keyed by the part's slug. What the
   * plan's parts are badged from: one read for the goal rather than one per part,
   * because the board draws every part and only one of them is in front of the
   * operator. → docs/spec/17-cockpit.md#the-description-a-reviewer-reads
   */
  goalDescriptions(issueNumber: number): Record<string, PrDescriptionVersion> {
    const prefix = `${issueOriginRef('part', issueNumber, '')}`;
    const rows = this.ctx
      .prep(
        `SELECT d.* FROM pr_descriptions d
           LEFT JOIN pr_description_bodies b ON b.origin_ref = d.origin_ref
          WHERE d.origin_ref LIKE @prefix || '%'
            AND d.version = ${newestInScope('d.origin_ref')}`,
      )
      .all({ prefix }) as DescriptionRow[];
    const out: Record<string, PrDescriptionVersion> = {};
    for (const row of rows) out[row.origin_ref.slice(prefix.length)] = this.toVersion(row);
    return out;
  }

  /**
   * Every part whose pull request is open and which nobody has written a word about.
   *
   * Anti-joined against `pr_description_bodies` rather than read off the plan, and
   * that is the whole point: the body record is written by `open_pr` itself, so a
   * part is asked about the moment its pull request exists. `plan_parts.pr_number`
   * is a *reading* of the world, filled in by a later cycle observing the branch —
   * asked there, the ask appears whenever the next world read happens to land, and
   * not at all on a part whose branch the observer could not match.
   *
   * Open is not decided here: the store holds no world. The caller drops the parts
   * whose pull request has since merged or closed.
   */
  undescribedOpenParts(): { originRef: string; prNumber: number; openedAt: string }[] {
    const rows = this.ctx
      .prep(
        `SELECT b.origin_ref AS origin_ref, b.pr_number AS pr_number, b.opened_at AS opened_at
           FROM pr_description_bodies b
          WHERE NOT EXISTS (
              SELECT 1 FROM pr_descriptions d WHERE d.origin_ref = b.origin_ref AND ${inScope('d')}
            )
            AND NOT EXISTS (
              SELECT 1 FROM pr_description_drafts h WHERE h.origin_ref = b.origin_ref AND h.handed_at IS NOT NULL
            )
          ORDER BY b.opened_at ASC`,
      )
      .all() as { origin_ref: string; pr_number: number; opened_at: string }[];
    return rows.map((r) => ({ originRef: r.origin_ref, prNumber: r.pr_number, openedAt: r.opened_at }));
  }

  /**
   * The part a pull request carries, or null for one this deployment did not open for
   * a part.
   *
   * The same record `undescribedOpenParts` is anti-joined against, read the other way
   * round — and for the same reason. `plan_parts.pr_number` is a *reading* of the
   * world filled in by a later cycle that matched the branch, so a page that resolved
   * its part there would offer the field whenever the next world read happened to
   * land, and never at all for a branch the observer could not match. `open_pr` writes
   * this row at the open.
   *
   * Newest first, because `origin_ref` is the key and nothing stops two parts from
   * having named one pull request over a deployment's life.
   * → docs/spec/pull-request-descriptions.md#the-pull-requests-own-page-is-where-it-is-written
   */
  partOfPullRequest(prNumber: number): string | null {
    const row = this.ctx
      .prep(
        `SELECT origin_ref FROM pr_description_bodies WHERE pr_number=? ORDER BY opened_at DESC, rowid DESC LIMIT 1`,
      )
      .get(prNumber) as { origin_ref: string } | undefined;
    return row?.origin_ref ?? null;
  }

  /**
   * The newest version of every part with a pull request on record that nobody has
   * read against its diff yet. Only the newest: a superseded version is text no
   * reviewer will meet. The caller drops the parts whose pull request is no longer open.
   * → docs/spec/pull-request-descriptions.md#every-description-is-checked-without-asking
   */
  uncheckedDescriptions(): DescriptionAwaitingCheck[] {
    const rows = this.ctx
      .prep(
        `SELECT d.id AS id, d.origin_ref AS origin_ref, b.pr_number AS pr_number, d.text AS text,
                d.authored_at AS authored_at
           FROM pr_descriptions d
           JOIN pr_description_bodies b ON b.origin_ref = d.origin_ref
          WHERE d.checked_at IS NULL
            AND d.version = ${newestInScope('d.origin_ref')}
          ORDER BY d.authored_at ASC`,
      )
      .all() as { id: string; origin_ref: string; pr_number: number; text: string; authored_at: string }[];
    return rows.map((r) => ({
      versionId: r.id,
      originRef: r.origin_ref,
      prNumber: r.pr_number,
      text: r.text,
      authoredAt: r.authored_at,
    }));
  }

  /**
   * The newest version of every part whose check found something, with the counts the
   * rail raises it by. A clean check is left out: nothing about it asks anything.
   * → docs/spec/pull-request-descriptions.md#what-the-check-raises
   */
  descriptionFeedback(): {
    originRef: string;
    prNumber: number;
    versionId: string;
    checkedAt: string;
    contradicted: number;
    gaps: number;
  }[] {
    const rows = this.ctx
      .prep(
        `SELECT d.id AS id, d.origin_ref AS origin_ref, b.pr_number AS pr_number, d.checked_at AS checked_at,
                SUM(f.kind = 'contradicted') AS contradicted, SUM(f.kind = 'gap') AS gaps
           FROM pr_descriptions d
           JOIN pr_description_bodies b ON b.origin_ref = d.origin_ref
           JOIN pr_description_findings f ON f.description_id = d.id
          WHERE d.checked_at IS NOT NULL
            AND d.dismissed_at IS NULL
            AND d.version = ${newestInScope('d.origin_ref')}
          GROUP BY d.id
          ORDER BY d.checked_at ASC`,
      )
      .all() as {
      id: string;
      origin_ref: string;
      pr_number: number;
      checked_at: string;
      contradicted: number;
      gaps: number;
    }[];
    return rows.map((r) => ({
      originRef: r.origin_ref,
      prNumber: r.pr_number,
      versionId: r.id,
      checkedAt: r.checked_at,
      contradicted: r.contradicted,
      gaps: r.gaps,
    }));
  }

  /** Every version that carries a check, newest first. The aggregate's input. */
  listCheckedDescriptions(): PrDescriptionVersion[] {
    const rows = this.ctx
      .prep(`SELECT * FROM pr_descriptions WHERE checked_at IS NOT NULL ORDER BY checked_at DESC, rowid DESC`)
      .all() as DescriptionRow[];
    return rows.map((r) => this.toVersion(r));
  }

  /**
   * Writes a check's findings onto the version it read, addressed by id rather than
   * by "the current one". The operator can edit while their own Claude Code is still
   * reading, and a report that landed on whatever happened to be newest would mark
   * text the session never saw.
   *
   * A check that found nothing is a real outcome and writes `checkedAt` with no
   * findings — which has to stay tellable from a version nobody checked.
   *
   * Returns null for a version that is not there, which is the honest answer to a
   * report naming an id the store does not hold.
   */
  recordCheck(input: { id: string; findings: readonly DescriptionFinding[] }): PrDescriptionVersion | null {
    const write = this.ctx.db.transaction((): PrDescriptionVersion | null => {
      const row = this.ctx.prep(`SELECT * FROM pr_descriptions WHERE id=?`).get(input.id) as DescriptionRow | undefined;
      if (row === undefined) return null;
      const checkedAt = this.ctx.now();
      // A re-check replaces the reading rather than appending to it: two sessions
      // over one text are two readings of it, and kept together they read as one
      // session that found twice as much.
      this.ctx.prep(`DELETE FROM pr_description_findings WHERE description_id=?`).run(input.id);
      for (const [i, finding] of input.findings.entries()) {
        this.ctx
          .prep(
            `INSERT INTO pr_description_findings (id, description_id, seq, kind, note, question)
             VALUES (@id, @descriptionId, @seq, @kind, @note, @question)`,
          )
          .run({
            id: `find_${nanoid(10)}`,
            descriptionId: input.id,
            seq: i + 1,
            kind: finding.kind,
            note: finding.note,
            question: finding.question,
          });
      }
      this.ctx
        .prep(`UPDATE pr_descriptions SET checked_at=@checkedAt, dismissed_at=NULL WHERE id=@id`)
        .run({ id: input.id, checkedAt });
      return { ...this.toVersion(row), checkedAt, findings: [...input.findings], dismissedAt: null };
    });
    return write();
  }

  /**
   * The operator's press to leave a check's findings as they are. Idempotent — a second
   * press keeps the first one's stamp. Addressed by pull request, because that is what both
   * surfaces that press it hold; false where its current version carries no findings to leave.
   * → docs/spec/pull-request-descriptions.md#leaving-it-as-is
   */
  dismissFindings(prNumber: number): boolean {
    const originRef = this.partOfPullRequest(prNumber);
    const current = originRef === null ? null : this.currentDescription(originRef);
    if (current === null || current.findings.length === 0) return false;
    this.ctx
      .prep(`UPDATE pr_descriptions SET dismissed_at=COALESCE(dismissed_at, @at) WHERE id=@id`)
      .run({ id: current.id, at: this.ctx.now() });
    return true;
  }

  /**
   * What `open_pr` wrote under this part — the evidence block and the reference — so
   * a description written afterwards can be put in front of it.
   *
   * Where the part is on its *second* pull request, this is also what hands the first
   * one's state to the first one: its versions are pinned to it and its draft dropped
   * (`open_pr` records the new one straight after). A repeat open of the same pull
   * request does none of that.
   * → docs/spec/pull-request-descriptions.md#a-part-with-a-second-pull-request
   */
  recordPrBody(input: { originRef: string; prNumber: number; tail: string }): void {
    const write = this.ctx.db.transaction((): void => {
      const standing = this.openPrNumber(input.originRef);
      if (standing !== null && standing !== input.prNumber) {
        this.ctx
          .prep(`UPDATE pr_descriptions SET pr_number=@standing WHERE origin_ref=@originRef AND pr_number IS NULL`)
          .run({ originRef: input.originRef, standing });
        this.ctx.prep(`DELETE FROM pr_description_drafts WHERE origin_ref=?`).run(input.originRef);
      }
      this.ctx
        .prep(
          `INSERT INTO pr_description_bodies (origin_ref, pr_number, tail, opened_at)
           VALUES (@originRef, @prNumber, @tail, @openedAt)
           ON CONFLICT(origin_ref) DO UPDATE SET pr_number=excluded.pr_number, tail=excluded.tail,
             opened_at=CASE WHEN pr_description_bodies.pr_number = excluded.pr_number
               THEN pr_description_bodies.opened_at ELSE excluded.opened_at END`,
        )
        .run({ ...input, openedAt: this.ctx.now() });
    });
    write();
  }

  /**
   * Every part whose newest description has not reached its pull request, with the
   * body that description composes. Only the newest: a rewrite supersedes what was
   * pushed before it, and pushing the chain would write four bodies to say the last
   * one.
   */
  unpushedDescriptions(): { id: string; prNumber: number; body: string }[] {
    const rows = this.ctx
      .prep(
        `SELECT d.id AS id, b.pr_number AS pr_number, d.text AS text, b.tail AS tail
           FROM pr_descriptions d
           JOIN pr_description_bodies b ON b.origin_ref = d.origin_ref
          WHERE d.pushed_at IS NULL AND d.pr_closed_at IS NULL
            AND d.version = ${newestInScope('d.origin_ref')}
          ORDER BY d.authored_at ASC`,
      )
      .all() as { id: string; pr_number: number; text: string; tail: string }[];
    return rows.map((r) => ({
      id: r.id,
      prNumber: r.pr_number,
      body: composeDescribedBody(r.text, r.tail),
    }));
  }

  /**
   * The parts on these pull requests, with the text the harness last put above each
   * footer — the newest version, else a handed draft, else nothing. What a body read
   * back off the provider is compared against.
   * → docs/spec/pull-request-descriptions.md#a-description-written-on-the-provider-is-adopted
   */
  bodiesOnRecord(
    prNumbers: readonly number[],
  ): { originRef: string; prNumber: number; tail: string; standing: string }[] {
    if (prNumbers.length === 0) return [];
    const rows = this.ctx
      .prep(
        `SELECT b.origin_ref AS origin_ref, b.pr_number AS pr_number, b.tail AS tail,
                COALESCE(d.text, CASE WHEN h.handed_at IS NOT NULL THEN h.text END, '') AS standing
           FROM pr_description_bodies b
           LEFT JOIN pr_descriptions d ON d.origin_ref = b.origin_ref
            AND d.version = ${newestInScope('b.origin_ref')}
           LEFT JOIN pr_description_drafts h ON h.origin_ref = b.origin_ref
          WHERE b.pr_number IN (SELECT value FROM json_each(?))
          ORDER BY b.opened_at ASC`,
      )
      .all(JSON.stringify(prNumbers)) as { origin_ref: string; pr_number: number; tail: string; standing: string }[];
    return rows.map((r) => ({ originRef: r.origin_ref, prNumber: r.pr_number, tail: r.tail, standing: r.standing }));
  }

  /**
   * The body the agent sent to `open_pr`, kept rather than shipped: the operator
   * decides whether it reaches the pull request.
   * → docs/spec/pull-request-descriptions.md#the-agents-draft
   */
  recordDraft(input: { originRef: string; prNumber: number; text: string }): void {
    this.ctx
      .prep(
        `INSERT INTO pr_description_drafts (origin_ref, pr_number, text, written_at)
         VALUES (@originRef, @prNumber, @text, @writtenAt)
         ON CONFLICT(origin_ref) DO UPDATE SET pr_number=excluded.pr_number, text=excluded.text,
           written_at=excluded.written_at, pushed_at=NULL, pr_closed_at=NULL`,
      )
      .run({ ...input, writtenAt: this.ctx.now() });
  }

  draftOf(originRef: string): PrDescriptionDraft | null {
    const row = this.ctx.prep(`SELECT * FROM pr_description_drafts WHERE origin_ref=?`).get(originRef) as
      DraftRow | undefined;
    return row ? toDraft(row) : null;
  }

  /**
   * The operator's press: the agent's draft goes onto the pull request. Idempotent —
   * a second press keeps the first one's stamp. Where the agent sent no body, the row
   * is created empty and rule `pr-describe` dispatches one to write it.
   */
  handOff(input: { originRef: string; prNumber: number; handedBy: string | null }): PrDescriptionDraft {
    this.ctx
      .prep(
        `INSERT INTO pr_description_drafts (origin_ref, pr_number, handed_by, handed_at)
         VALUES (@originRef, @prNumber, @handedBy, @handedAt)
         ON CONFLICT(origin_ref) DO UPDATE SET
           handed_by=COALESCE(pr_description_drafts.handed_by, excluded.handed_by),
           handed_at=COALESCE(pr_description_drafts.handed_at, excluded.handed_at)`,
      )
      .run({ ...input, handedAt: this.ctx.now() });
    return this.draftOf(input.originRef) as PrDescriptionDraft;
  }

  /** Handed over with no draft to hand: what rule `pr-describe` dispatches for. */
  pendingDrafts(): PrDescriptionDraft[] {
    const rows = this.ctx
      .prep(
        `SELECT h.* FROM pr_description_drafts h
           LEFT JOIN pr_description_bodies b ON b.origin_ref = h.origin_ref
          WHERE h.handed_at IS NOT NULL AND h.text IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM pr_descriptions d WHERE d.origin_ref = h.origin_ref AND ${inScope('d')}
            )
          ORDER BY h.handed_at ASC`,
      )
      .all() as DraftRow[];
    return rows.map(toDraft);
  }

  /**
   * The late draft `pr_describe` writes, against a pull request the operator handed
   * over. Null where nobody did, which is the honest answer to a write nobody asked for.
   */
  writeHandedDraft(input: { prNumber: number; text: string }): PrDescriptionDraft | null {
    const row = this.ctx
      .prep(`SELECT * FROM pr_description_drafts WHERE pr_number=? AND handed_at IS NOT NULL`)
      .get(input.prNumber) as DraftRow | undefined;
    if (row === undefined) return null;
    this.recordDraft({ originRef: row.origin_ref, prNumber: row.pr_number, text: input.text });
    return this.draftOf(row.origin_ref);
  }

  /**
   * Handed-over drafts not yet on their pull request, composed with the tail `open_pr`
   * recorded. A part the operator has written a version for is left out: a person's
   * description outranks the agent's, and pushing both would race.
   */
  unpushedDrafts(): { originRef: string; prNumber: number; body: string }[] {
    const rows = this.ctx
      .prep(
        `SELECT h.origin_ref AS origin_ref, b.pr_number AS pr_number, h.text AS text, b.tail AS tail
           FROM pr_description_drafts h
           JOIN pr_description_bodies b ON b.origin_ref = h.origin_ref
          WHERE h.handed_at IS NOT NULL AND h.text IS NOT NULL AND h.pushed_at IS NULL AND h.pr_closed_at IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM pr_descriptions d WHERE d.origin_ref = h.origin_ref AND ${inScope('d')}
            )
          ORDER BY h.handed_at ASC`,
      )
      .all() as { origin_ref: string; pr_number: number; text: string; tail: string }[];
    return rows.map((r) => ({
      originRef: r.origin_ref,
      prNumber: r.pr_number,
      body: [r.text.trim(), r.tail.trim()].filter((part) => part !== '').join('\n\n'),
    }));
  }

  markDraftPushed(originRef: string): void {
    this.ctx
      .prep(`UPDATE pr_description_drafts SET pushed_at=@pushedAt WHERE origin_ref=@originRef`)
      .run({ originRef, pushedAt: this.ctx.now() });
  }

  /**
   * Settles a version owed to a pull request that closed before it got there. Not
   * `pushed_at`: that means the text reached the pull request, and it never did.
   * → docs/spec/pull-request-descriptions.md#a-closed-pull-request-is-owed-nothing
   */
  markPrClosed(id: string): void {
    this.ctx.prep(`UPDATE pr_descriptions SET pr_closed_at=@at WHERE id=@id`).run({ id, at: this.ctx.now() });
  }

  markDraftPrClosed(originRef: string): void {
    this.ctx
      .prep(`UPDATE pr_description_drafts SET pr_closed_at=@at WHERE origin_ref=@originRef`)
      .run({ originRef, at: this.ctx.now() });
  }

  /** Records that a version reached its pull request. */
  markPushed(id: string): void {
    this.ctx.prep(`UPDATE pr_descriptions SET pushed_at=@pushedAt WHERE id=@id`).run({ id, pushedAt: this.ctx.now() });
  }

  private findingsOf(descriptionId: string): DescriptionFinding[] {
    const rows = this.ctx
      .prep(`SELECT kind, note, question FROM pr_description_findings WHERE description_id=? ORDER BY seq ASC`)
      .all(descriptionId) as { kind: DescriptionFinding['kind']; note: string; question: DescriptionQuestion | null }[];
    return rows.map((r) => ({ kind: r.kind, note: r.note, question: r.question }));
  }

  private toVersion(r: DescriptionRow): PrDescriptionVersion {
    return {
      id: r.id,
      originRef: r.origin_ref,
      version: r.version,
      supersedes: r.supersedes,
      text: r.text,
      author: r.author,
      authoredAt: r.authored_at,
      via: r.written_via,
      checkedAt: r.checked_at,
      findings: r.checked_at === null ? [] : this.findingsOf(r.id),
      dismissedAt: r.dismissed_at,
    };
  }
}

interface DescriptionRow {
  id: string;
  origin_ref: string;
  version: number;
  supersedes: string | null;
  text: string;
  author: string | null;
  authored_at: string;
  written_via: DescriptionChannel;
  checked_at: string | null;
  dismissed_at: string | null;
}

interface DraftRow {
  origin_ref: string;
  pr_number: number;
  text: string | null;
  written_at: string | null;
  handed_by: string | null;
  handed_at: string | null;
  pushed_at: string | null;
}

function toDraft(r: DraftRow): PrDescriptionDraft {
  return {
    originRef: r.origin_ref,
    prNumber: r.pr_number,
    text: r.text,
    writtenAt: r.written_at,
    handedBy: r.handed_by,
    handedAt: r.handed_at,
    pushedAt: r.pushed_at,
  };
}
