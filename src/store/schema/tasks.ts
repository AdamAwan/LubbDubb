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
  mcp_servers TEXT
);

CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);

CREATE INDEX IF NOT EXISTS idx_tasks_origin ON tasks(origin_ref);

CREATE INDEX IF NOT EXISTS idx_tasks_updated ON tasks(updated_at);

-- A task's brief, apart from its row: the held task list scans every row, and a brief in the row
-- made that scan read every brief's overflow pages. → docs/spec/13-store-reads.md#held-lists
CREATE TABLE IF NOT EXISTS task_prompts (
  task_id TEXT PRIMARY KEY,
  prompt  TEXT NOT NULL
);
`;
