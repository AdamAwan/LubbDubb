export const PREVIEWS_SCHEMA = `
-- Each goal supervisor's answer to "is this pull request worth previewing locally?" (see PreviewStore).
-- Append-only: the newest row for a pull request is its decision.
CREATE TABLE IF NOT EXISTS previews (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  goal        INTEGER NOT NULL,
  pr          INTEGER NOT NULL,
  head        TEXT,
  worth       INTEGER NOT NULL,
  why         TEXT NOT NULL,
  show        TEXT,
  entry       TEXT,               -- the local_queue row a yes asked for
  skipped     TEXT,               -- why a yes was not run
  decided_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_previews_goal ON previews(goal, pr);
CREATE INDEX IF NOT EXISTS idx_previews_entry ON previews(entry);
`;
