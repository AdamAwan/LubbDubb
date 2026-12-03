export const SIGNALS_SCHEMA = `
-- The project's signals as the signals turn last summarised them, and each refresh turn.
-- → docs/spec/18-signals.md#the-record
CREATE TABLE IF NOT EXISTS project_signals (
  name        TEXT PRIMARY KEY,
  summary     TEXT NOT NULL,
  fetched_at  TEXT NOT NULL,
  fresh_until TEXT NOT NULL,
  refresh_id  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS signal_refreshes (
  id         TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  ended_at   TEXT,
  status     TEXT NOT NULL,
  summary    TEXT,
  cost_usd   REAL
);
CREATE INDEX IF NOT EXISTS signal_refreshes_started ON signal_refreshes (started_at);
`;
