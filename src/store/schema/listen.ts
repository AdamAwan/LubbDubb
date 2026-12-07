export const LISTEN_SCHEMA = `
-- What the listen loop holds that must outlive a restart: the listener's queue and
-- sent list, and which pull requests auto-send has already sent. One JSON row per
-- holder, written whole on every change. → docs/spec/11-needs-you.md#the-listen-loop-across-a-restart
CREATE TABLE IF NOT EXISTS listen_memory (
  holder     TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;
