import type { PrReview, PrReviewInput } from '../types.js';
import type { ColumnMigrations } from './migrate.js';
import type { StoreContext } from './context.js';
import { RowList, type HeldRow } from './rowList.js';

// → docs/spec/14-persistence.md

export const PR_REVIEW_COLUMNS: ColumnMigrations = {
  pr_reviews: {
    published_thread: 'TEXT',
    departures: 'TEXT',
  },
};

export class PrReviewStore {
  private readonly reviews: RowList<PrReview>;

  constructor(private readonly ctx: StoreContext) {
    this.reviews = new RowList(ctx.db, {
      all: () =>
        (ctx.prep(`SELECT * FROM pr_reviews ORDER BY reviewed_at DESC, pr_number ASC`).all() as Row[]).map(heldReview),
      one: (id) => {
        const row = ctx.prep(`SELECT * FROM pr_reviews WHERE pr_number=?`).get(Number(id)) as Row | undefined;
        return row === undefined ? undefined : heldReview(row);
      },
      before: (a, b) =>
        a.value.reviewedAt > b.value.reviewedAt || (a.value.reviewedAt === b.value.reviewedAt && a.rowid < b.rowid),
    });
  }

  recordPrReview(input: PrReviewInput): PrReview {
    const reviewedAt = this.ctx.now();
    this.ctx
      .prep(
        `INSERT INTO pr_reviews (pr_number, head_sha, verdict, summary, findings, departures, agent_id, reviewed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(pr_number) DO UPDATE SET
           head_sha = excluded.head_sha,
           verdict = excluded.verdict,
           summary = excluded.summary,
           findings = excluded.findings,
           departures = excluded.departures,
           agent_id = excluded.agent_id,
           reviewed_at = excluded.reviewed_at,
           -- Cleared, because this is a *new* reading: the thread the last one was
           -- published into answers findings this row no longer carries, and a
           -- resolution on it would report the new ones as dealt with.
           published_thread = NULL`,
      )
      .run(
        input.prNumber,
        input.headSha,
        input.verdict,
        input.summary,
        JSON.stringify(input.findings),
        JSON.stringify(input.departures ?? []),
        input.agentId,
        reviewedAt,
      );
    this.reviews.changed(String(input.prNumber));
    return { ...input, reviewedAt, publishedThread: null };
  }

  recordPrReviewPublished(prNumber: number, threadId: string, reviewedAt: string | null = null): void {
    this.ctx
      .prep(`UPDATE pr_reviews SET published_thread=? WHERE pr_number=? AND (? IS NULL OR reviewed_at=?)`)
      .run(threadId, prNumber, reviewedAt, reviewedAt);
    this.reviews.changed(String(prNumber));
  }

  listPrReviews(): PrReview[] {
    return this.reviews.list();
  }
}

function heldReview(r: Row): HeldRow<PrReview> {
  return { id: String(r.pr_number), rowid: r.pr_number, value: hydrate(r) };
}

interface Row {
  pr_number: number;
  head_sha: string | null;
  verdict: string;
  summary: string;
  findings: string;
  departures: string | null | undefined;
  agent_id: string | null;
  reviewed_at: string;
  published_thread: string | null;
}

function hydrate(row: Row): PrReview {
  return {
    prNumber: row.pr_number,
    headSha: row.head_sha,
    verdict: row.verdict === 'findings' ? 'findings' : 'clear',
    summary: row.summary,
    findings: parseFindings(row.findings),
    departures: parseFindings(row.departures ?? '[]'),
    agentId: row.agent_id,
    reviewedAt: row.reviewed_at,
    publishedThread: row.published_thread ?? null,
  };
}

function parseFindings(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string') : [];
  } catch {
    return [];
  }
}
