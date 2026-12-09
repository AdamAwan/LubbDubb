export const ISSUE_COMMENTS_SCHEMA = `
-- → docs/spec/14-persistence.md
CREATE TABLE IF NOT EXISTS issue_comments_sent (
  issue_number INTEGER NOT NULL,
  comment_ref  TEXT NOT NULL,     -- the provider's id, as upsertIssueComment answered it
  sent_at      TEXT NOT NULL,
  PRIMARY KEY (issue_number, comment_ref)
);

-- → docs/spec/40-tracker-fields.md
CREATE TABLE IF NOT EXISTS tracker_slots_written (
  issue_number INTEGER NOT NULL,
  slot         TEXT NOT NULL,
  value_hash   TEXT NOT NULL,     -- sha256 of the value last written; the empty hash for a cleared slot
  written_at   TEXT NOT NULL,
  PRIMARY KEY (issue_number, slot)
);
`;
