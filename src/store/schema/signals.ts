export const SIGNALS_SCHEMA = `
-- The project's signals as the signals turn last summarised them, and each refresh turn.
-- → docs/spec/signals.md#the-record
CREATE TABLE IF NOT EXISTS project_signals (
  name        TEXT PRIMARY KEY,
  summary     TEXT NOT NULL,
  fetched_at  TEXT NOT NULL,
  fresh_until TEXT NOT NULL,
  refresh_id  TEXT NOT NULL,
  changed_at  TEXT
);

-- A signal's entries, each naming the feature or module it concerns, or neither (scope 'everyone').
CREATE TABLE IF NOT EXISTS signal_entries (
  signal   TEXT NOT NULL,
  scope    TEXT NOT NULL,
  feature  INTEGER,
  module   TEXT,
  summary  TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (signal, scope)
);

CREATE TABLE IF NOT EXISTS signal_refreshes (
  id         TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  ended_at   TEXT,
  status     TEXT NOT NULL,
  summary    TEXT,
  cost_usd   REAL,
  script     TEXT
);
CREATE INDEX IF NOT EXISTS signal_refreshes_started ON signal_refreshes (started_at);
`;
