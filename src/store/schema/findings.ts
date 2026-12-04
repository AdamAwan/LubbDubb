export const FINDINGS_SCHEMA = `
-- A finding acted on: which action, when, and what the finding said then, one row per act.
-- → docs/spec/25-insights.md#acting-on-a-finding
CREATE TABLE IF NOT EXISTS findings (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  subject  TEXT NOT NULL,
  checks   TEXT NOT NULL,
  sentence TEXT NOT NULL,
  action   TEXT NOT NULL,
  acted_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS findings_subject ON findings (subject, acted_at);
`;
