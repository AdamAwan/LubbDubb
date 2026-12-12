export const REVIEW_DECISIONS_SCHEMA = `
-- A goal supervisor's decisions on the review across its open pull requests (see
-- ReviewDecisionStore). Append-only: the newest row for a goal is its decisions, and
-- covers lists the thread refs it was decided on.
CREATE TABLE IF NOT EXISTS review_decisions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  goal        INTEGER NOT NULL,
  decisions   TEXT NOT NULL,
  covers      TEXT NOT NULL,      -- JSON array of thread signal refs
  reason      TEXT NOT NULL,
  decided_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_review_decisions_goal ON review_decisions(goal, id);
`;
