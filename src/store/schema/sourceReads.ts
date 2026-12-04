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

-- A read an owner registered to run on a cadence. → docs/spec/26-source-reads.md#standing-reads
CREATE TABLE IF NOT EXISTS standing_reads (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  owner          INTEGER NOT NULL,
  spec           TEXT NOT NULL,
  every_minutes  INTEGER NOT NULL,
  until_at       TEXT,
  condition      TEXT NOT NULL,
  deliver        TEXT NOT NULL,
  reason         TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'active',
  ended_why      TEXT,
  created_at     TEXT NOT NULL,
  next_due_at    TEXT NOT NULL,
  last_run_id    INTEGER,
  unknown_streak INTEGER NOT NULL DEFAULT 0,
  episode_open   INTEGER NOT NULL DEFAULT 0,
  episodes       INTEGER NOT NULL DEFAULT 0,
  last_answered  TEXT,
  prompt         TEXT,
  handed_from    INTEGER,
  proof_item     TEXT
);
CREATE INDEX IF NOT EXISTS standing_reads_due ON standing_reads (next_due_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS standing_reads_owner ON standing_reads (owner, status);

-- A fixed question a reading turn asked of what a read found. → docs/spec/26-source-reads.md#questions
CREATE TABLE IF NOT EXISTS read_questions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  owner       INTEGER NOT NULL,
  standing_id INTEGER,
  question    TEXT NOT NULL,
  reason      TEXT NOT NULL,
  spec        TEXT NOT NULL,
  run_id      INTEGER,
  items_key   TEXT,
  status      TEXT NOT NULL DEFAULT 'asking',
  answer      TEXT,
  quotes      TEXT NOT NULL DEFAULT '[]',
  why         TEXT,
  from_record INTEGER NOT NULL DEFAULT 0,
  asked_at    TEXT NOT NULL,
  answered_at TEXT
);
CREATE INDEX IF NOT EXISTS read_questions_items ON read_questions (items_key) WHERE status = 'answered';
CREATE INDEX IF NOT EXISTS read_questions_owner ON read_questions (owner, id);
`;
