export const STANDUPS_SCHEMA = `
-- Each standup turn: the shareable update it wrote, or why it wrote none.
-- → docs/spec/17-standup.md#the-record
CREATE TABLE IF NOT EXISTS standups (
  id         TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  ended_at   TEXT,
  status     TEXT NOT NULL,
  cause      TEXT NOT NULL,
  since      TEXT NOT NULL,
  text       TEXT,
  why        TEXT,
  cost_usd   REAL
);
CREATE INDEX IF NOT EXISTS standups_started ON standups (started_at);
`;
