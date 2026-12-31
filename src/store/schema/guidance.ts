export const GUIDANCE_SCHEMA = `
-- What a supervisor told the work under it, and what it said that rests on. → docs/spec/guidance.md
CREATE TABLE IF NOT EXISTS supervisor_guidance (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  by_key       INTEGER NOT NULL,
  by_name      TEXT NOT NULL,
  goal         INTEGER NOT NULL,
  kind         TEXT NOT NULL,         -- answer | release | brief | send_back | note
  asked        TEXT,
  said         TEXT NOT NULL,
  basis        TEXT NOT NULL,         -- JSON: [{from, where, quote, checked}]
  agent_id     TEXT,
  at           TEXT NOT NULL,
  correction   TEXT,
  corrected_at TEXT
);
CREATE INDEX IF NOT EXISTS supervisor_guidance_goal ON supervisor_guidance (goal, id);
CREATE INDEX IF NOT EXISTS supervisor_guidance_at ON supervisor_guidance (at);
`;
