export const SHELVES_SCHEMA = `
-- A worker stopped while it waited on the operator, holding its origin, branch and worktree
-- until its question is answered and it resumes, or the question is dismissed.
-- → docs/spec/15-shelving.md
CREATE TABLE IF NOT EXISTS shelves (
  id              TEXT PRIMARY KEY,
  goal            INTEGER NOT NULL,
  origin_ref      TEXT NOT NULL,
  branch          TEXT,
  cwd             TEXT NOT NULL,
  agent_id        TEXT NOT NULL,
  task_id         TEXT NOT NULL,
  session_id      TEXT,
  question        TEXT NOT NULL,
  escalation_id   TEXT,
  reason          TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'shelved',
  answer          TEXT,
  resumed_task_id TEXT,
  shelved_at      TEXT NOT NULL,
  answered_at     TEXT,
  settled_at      TEXT
);
-- Its predicate is the open statuses; changing them means dropping the index by name first.
CREATE UNIQUE INDEX IF NOT EXISTS shelves_open_origin ON shelves (origin_ref) WHERE status IN ('shelved', 'answered');
`;
