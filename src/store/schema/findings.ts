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

-- A supervisor's judgement of a finding: its why and the actions it chose. Never a number.
-- → docs/spec/25-insights.md#who-counts-and-who-judges
CREATE TABLE IF NOT EXISTS finding_filings (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  filer    INTEGER NOT NULL,
  subject  TEXT NOT NULL,
  why      TEXT NOT NULL,
  actions  TEXT NOT NULL,
  filed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS finding_filings_subject ON finding_filings (subject, filed_at);
-- A count that tripped, told to its owner once per trip; cleared once it no longer holds.
CREATE TABLE IF NOT EXISTS finding_trips (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  subject    TEXT NOT NULL,
  check_key  TEXT NOT NULL,
  owner      INTEGER,
  tripped_at TEXT NOT NULL,
  cleared_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS finding_trips_open ON finding_trips (subject, check_key) WHERE cleared_at IS NULL;
`;
