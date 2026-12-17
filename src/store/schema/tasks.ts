export const TASKS_SCHEMA = `
CREATE TABLE IF NOT EXISTS tasks (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  title       TEXT NOT NULL,
  branch      TEXT,
  origin_ref  TEXT,
  origin_title    TEXT,
  origin_summary  TEXT,
  dispatch_reason TEXT,
  status      TEXT NOT NULL,
  agent_id    TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  rule        TEXT,
  ci_checks   TEXT,
  model       TEXT,
  effort      TEXT,
  permission_mode TEXT,
  permission_auto_approve INTEGER,
  profile     TEXT,
  profile_source TEXT,
  mcp_servers TEXT,
  start_head  TEXT
);

CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);

CREATE INDEX IF NOT EXISTS idx_tasks_origin ON tasks(origin_ref);

CREATE INDEX IF NOT EXISTS idx_tasks_updated ON tasks(updated_at);

-- The held task list reads every row newest first; this gives it that order without a sort.
CREATE INDEX IF NOT EXISTS idx_tasks_created ON tasks(created_at DESC);
`;
