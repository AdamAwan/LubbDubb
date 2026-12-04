export const SEND_BACKS_SCHEMA = `
-- Delivered work returned for more, one row per return. ref names what was returned, so a re-read
-- of the same review, verdict or reading records once. → docs/spec/25-insights.md#send-backs
CREATE TABLE IF NOT EXISTS send_backs (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  goal   INTEGER NOT NULL,
  at     TEXT NOT NULL,
  kind   TEXT NOT NULL,
  ref    TEXT NOT NULL,
  detail TEXT,
  UNIQUE (kind, ref)
);
CREATE INDEX IF NOT EXISTS send_backs_goal ON send_backs (goal, at);
CREATE INDEX IF NOT EXISTS send_backs_at ON send_backs (at);
`;
