import type { StoreContext } from './context.js';

// → docs/spec/40-discussions.md#pulling-tracker-comments-in

export class IssueCommentStore {
  constructor(private readonly ctx: StoreContext) {}

  recordIssueCommentSent(issueNumber: number, commentRef: string): void {
    this.ctx
      .prep(`INSERT OR IGNORE INTO issue_comments_sent (issue_number, comment_ref, sent_at) VALUES (?,?,?)`)
      .run(issueNumber, commentRef, this.ctx.now());
  }

  issueCommentRefs(issueNumber: number): ReadonlySet<string> {
    const rows = this.ctx.prep(`SELECT comment_ref FROM issue_comments_sent WHERE issue_number=?`).all(issueNumber) as {
      comment_ref: string;
    }[];
    return new Set(rows.map((r) => r.comment_ref));
  }

  /** → docs/spec/40-tracker-fields.md#the-desk */
  slotHash(issueNumber: number, slot: string): string | null {
    const row = this.ctx
      .prep(`SELECT value_hash FROM tracker_slots_written WHERE issue_number=? AND slot=?`)
      .get(issueNumber, slot) as { value_hash: string } | undefined;
    return row?.value_hash ?? null;
  }

  recordSlotWritten(issueNumber: number, slot: string, valueHash: string): void {
    this.ctx
      .prep(
        `INSERT INTO tracker_slots_written (issue_number, slot, value_hash, written_at) VALUES (?,?,?,?)
         ON CONFLICT (issue_number, slot) DO UPDATE SET value_hash=excluded.value_hash, written_at=excluded.written_at`,
      )
      .run(issueNumber, slot, valueHash, this.ctx.now());
  }
}
