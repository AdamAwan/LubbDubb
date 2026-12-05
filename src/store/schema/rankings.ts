export const RANKINGS_SCHEMA = `
-- Each priorities turn: the order it gave the queue, or why it gave none.
-- → docs/spec/14-priorities.md#the-record
CREATE TABLE IF NOT EXISTS priority_rankings (
  id         TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  ended_at   TEXT,
  status     TEXT NOT NULL,
  summary    TEXT,
  shown      INTEGER NOT NULL DEFAULT 0,
  cost_usd   REAL
);
CREATE INDEX IF NOT EXISTS priority_rankings_started ON priority_rankings (started_at);

CREATE TABLE IF NOT EXISTS priority_ranking_entries (
  ranking_id TEXT NOT NULL,
  origin     TEXT NOT NULL,
  rank       INTEGER NOT NULL,
  reason     TEXT NOT NULL,
  PRIMARY KEY (ranking_id, origin)
);

-- The operator's asks a ranking was shown; a reason marks one it said to handle first.
-- → docs/spec/14-priorities.md#urgent-asks
CREATE TABLE IF NOT EXISTS priority_ranking_asks (
  ranking_id TEXT NOT NULL,
  ask_id     TEXT NOT NULL,
  reason     TEXT,
  PRIMARY KEY (ranking_id, ask_id)
);
`;
