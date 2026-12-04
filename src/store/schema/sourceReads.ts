export const SOURCE_READS_SCHEMA = `
-- Every read the harness ran for a supervisor: a query or a script, now or standing.
-- → docs/spec/26-source-reads.md#the-record
CREATE TABLE IF NOT EXISTS read_runs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  owner       INTEGER NOT NULL,
  standing_id INTEGER,
  read_key    TEXT NOT NULL,
  spec        TEXT NOT NULL,
  script      TEXT,
  status      TEXT NOT NULL,
  verdict     TEXT,
  seen        INTEGER,
  summary     TEXT NOT NULL,
  rows        TEXT,
  row_count   INTEGER NOT NULL DEFAULT 0,
  vals        TEXT NOT NULL DEFAULT '{}',
  detail      TEXT,
  personal    INTEGER NOT NULL DEFAULT 0,
  started_at  TEXT NOT NULL,
  ms          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS read_runs_key ON read_runs (read_key, started_at);
CREATE INDEX IF NOT EXISTS read_runs_standing ON read_runs (standing_id, id) WHERE standing_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS read_runs_script ON read_runs (script) WHERE script IS NOT NULL;
`;
