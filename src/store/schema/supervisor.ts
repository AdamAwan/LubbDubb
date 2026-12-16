import { LAST_WORD_SQL } from '../rows/supervisor.js';

export const SUPERVISOR_SCHEMA = `
-- One supervisor per goal: a saved conversation, woken for one turn on news.
-- → docs/spec/supervisor.md
CREATE TABLE IF NOT EXISTS supervisors (
  goal             INTEGER PRIMARY KEY,
  session_id       TEXT,
  status           TEXT NOT NULL DEFAULT 'idle',
  notes            TEXT NOT NULL DEFAULT '',
  turns            INTEGER NOT NULL DEFAULT 0,
  session_turns    INTEGER NOT NULL DEFAULT 0,
  failed_wakes     INTEGER NOT NULL DEFAULT 0,
  last_wake_at     TEXT,
  watch_started_at TEXT,
  watch_limit_at   TEXT,
  watch_extended_at TEXT,
  watch_extension_note TEXT,
  created_at       TEXT NOT NULL
);

-- A feature's or module's case for its work, read by the ranking. → docs/spec/priorities.md#the-owners-case
CREATE TABLE IF NOT EXISTS owner_cases (
  owner      INTEGER PRIMARY KEY,
  text       TEXT NOT NULL,
  written_at TEXT NOT NULL
);

-- News for a supervisor, delivered at least once: claimed by a wake, acknowledged
-- only after the turn that received it ended.
CREATE TABLE IF NOT EXISTS supervisor_events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  goal         INTEGER NOT NULL,
  kind         TEXT NOT NULL,
  summary      TEXT NOT NULL,
  payload      TEXT NOT NULL DEFAULT '{}',
  dedupe_key   TEXT,
  created_at   TEXT NOT NULL,
  wake_id      TEXT,
  delivered_at TEXT,
  held         INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS supervisor_events_dedupe ON supervisor_events (dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS supervisor_events_undelivered ON supervisor_events (goal, id) WHERE delivered_at IS NULL;

-- Each wake started, for the hourly budget, and how its turn ended and what it cost.
CREATE TABLE IF NOT EXISTS supervisor_wakes (
  wake_id       TEXT PRIMARY KEY,
  goal          INTEGER NOT NULL,
  started_at    TEXT NOT NULL,
  ended_at      TEXT,
  outcome       TEXT,
  cost_usd      REAL,
  input_tokens  INTEGER,
  output_tokens INTEGER,
  session_id    TEXT,
  cache_read_tokens     INTEGER,
  cache_creation_tokens INTEGER
);
CREATE INDEX IF NOT EXISTS supervisor_wakes_goal ON supervisor_wakes (goal, started_at);
CREATE INDEX IF NOT EXISTS supervisor_wakes_started ON supervisor_wakes (started_at);

-- The operator's last reset of the wake budget: no wake before it counts. One row. → docs/spec/supervisor.md#budget
CREATE TABLE IF NOT EXISTS supervisor_budget_resets (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  at TEXT NOT NULL
);

-- What a supervisor chose, standing until it is executed or dropped. → docs/spec/moves.md#picks
CREATE TABLE IF NOT EXISTS supervisor_picks (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  goal       INTEGER NOT NULL,
  menu_key   TEXT,
  action     TEXT,
  note       TEXT,
  reason     TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'pending',
  detail     TEXT,
  created_at TEXT NOT NULL,
  closed_at  TEXT
);
CREATE INDEX IF NOT EXISTS supervisor_picks_pending ON supervisor_picks (goal, id) WHERE status = 'pending';

-- Wake me later. → docs/spec/post-merge.md#timers
CREATE TABLE IF NOT EXISTS supervisor_timers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  goal       INTEGER NOT NULL,
  due_at     TEXT NOT NULL,
  note       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  fired_at   TEXT
);
CREATE INDEX IF NOT EXISTS supervisor_timers_pending ON supervisor_timers (due_at) WHERE fired_at IS NULL;

-- Every wake and decision, in plain lines; append-only, removed only by retention.
-- → docs/spec/feed.md
CREATE TABLE IF NOT EXISTS supervisor_feed (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      TEXT NOT NULL,
  goal    INTEGER,
  wake_id TEXT,
  kind    TEXT NOT NULL,
  text    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS supervisor_feed_goal ON supervisor_feed (goal, id);
CREATE INDEX IF NOT EXISTS supervisor_feed_at ON supervisor_feed (at);
-- Its predicate is LAST_WORD_KINDS; changing it means dropping the index by name first.
CREATE INDEX IF NOT EXISTS supervisor_feed_word ON supervisor_feed (goal, id) WHERE kind IN (${LAST_WORD_SQL});

-- A goal's proof plan, one row per version; only the newest counts.
-- → docs/spec/post-merge.md#the-proof-plan
CREATE TABLE IF NOT EXISTS proof_plans (
  goal       INTEGER NOT NULL,
  version    INTEGER NOT NULL,
  items      TEXT NOT NULL,
  done_when  TEXT NOT NULL,
  cannot_check TEXT,
  status     TEXT NOT NULL DEFAULT 'proposed',
  note       TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (goal, version)
);

-- Append-only: a later reading never overwrites an earlier one. → docs/spec/post-merge.md#evidence
CREATE TABLE IF NOT EXISTS goal_evidence (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  goal        INTEGER NOT NULL,
  item        TEXT NOT NULL,
  environment TEXT,
  verdict     TEXT NOT NULL,
  seen        INTEGER NOT NULL,
  summary     TEXT NOT NULL,
  detail      TEXT NOT NULL,
  capture     TEXT,
  by_agent    TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS goal_evidence_goal ON goal_evidence (goal, id);
`;
