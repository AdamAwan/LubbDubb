export const POOL_SCHEMA = `
-- The cross-fleet pool's mirror of everybody else's documents (docs/spec/pool.md).
--
-- **Derived and wholly replaceable**: rewritten on every poll, so dropping it and
-- re-polling gives an identical one. That is what keeps the pool from becoming
-- authoritative locally — every fleet's own SQLite stays the truth about that
-- fleet, and everything here is re-derivable from the documents.
--
-- Everybody else's digests, one row per (fleet, day, section key). Replaced whole
-- on every poll for that reason: it is a mirror, not a ledger.
--
-- "section" and "key" rather than a column per dimension, because the sections do
-- not share a key space — byPhase is a SpendPhase, byCause is a kind/cause/guard
-- triple, byCheck is a provider's own check name — and a table per section would
-- be three tables the aggregator has to remember to read all of.
CREATE TABLE IF NOT EXISTS pool_digest_rows (
  fleet_id TEXT NOT NULL,
  project  TEXT NOT NULL,
  day      TEXT NOT NULL,            -- a UTC day, YYYY-MM-DD. Never local midnight.
  section  TEXT NOT NULL,            -- phase | cause | check | unaccounted | unmeasured | usage | throughput | choice | rule | version | fault
  key      TEXT NOT NULL,            -- the section's own key; empty for the two totals
  count    INTEGER NOT NULL,         -- runs, or accounts, or dispatches — the section says which
  cost_usd REAL,                     -- null where a window measured nothing; never 0.00 for it
  partial  INTEGER NOT NULL,         -- 1 for the origin's current day: counts in a total, never an average
  PRIMARY KEY (fleet_id, day, section, key)
);

-- One row per fleet whose document this harness has parsed, and the mirror's own
-- honesty: a fleet that is ahead of this build, one that could not be parsed, and
-- one that simply has not published are three different facts, and folding them
-- into an absence would say in the operator's words that nobody else knows
-- anything. → docs/spec/environments.md#the-three-verdicts, one level up.
CREATE TABLE IF NOT EXISTS pool_fleets (
  fleet_id      TEXT PRIMARY KEY,
  project       TEXT,
  digest_at     TEXT,                -- publishedAt of its digest document, or null
  ahead         INTEGER NOT NULL,    -- 1 when it wrote a schema version this build skips
  behind        INTEGER NOT NULL DEFAULT 0, -- 1 when it wrote an older schema version: listed, never counted
  seen_at       TEXT NOT NULL
);

-- What this fleet has published, and whether it still matches what the store says.
-- One row per kind, so the two documents keep their own cadences.
--
-- "dirty" is a **hint and not a queue**: because publish is a whole-document put,
-- five rulings in a minute collapse to one publish and a failed push simply stays
-- dirty. "content_hash" is the truth — the slow clock re-derives both documents and
-- compares, so anything the flag loses to a crash self-heals within the hour.
CREATE TABLE IF NOT EXISTS pool_publications (
  kind          TEXT PRIMARY KEY,    -- digest
  content_hash  TEXT,                -- of the document last published successfully
  published_at  TEXT,
  dirty         INTEGER NOT NULL,
  checked_at    TEXT                 -- when the backstop last re-derived and compared
);

-- Which harness version this fleet ran on each UTC day — this fleet's own record,
-- not the mirror's, and the only place one exists: the envelope's harnessVersion
-- is today's alone. Written by the pool desk, so a day the pool was off is a day
-- with no row. → docs/spec/pool.md#the-trend-sections
CREATE TABLE IF NOT EXISTS pool_harness_days (
  day      TEXT NOT NULL,            -- a UTC day, YYYY-MM-DD
  version  TEXT NOT NULL,
  PRIMARY KEY (day, version)
);

-- Everybody else's adopted repo lessons, from the digest's lessons section: counts
-- and a link, never a title or a check name. Replaced and expired with that fleet's
-- digest rows. Two fleets on one repository publish one lesson under one URL, so the
-- read keeps one row per pr_url. → docs/spec/pool.md#the-lessons-section
CREATE TABLE IF NOT EXISTS pool_lessons (
  fleet_id            TEXT NOT NULL,
  project             TEXT NOT NULL,
  kind                TEXT NOT NULL,   -- ci | review
  cause               TEXT NOT NULL,   -- a RemedyCause
  documented          INTEGER NOT NULL,
  undocumented        INTEGER NOT NULL,
  fix                 TEXT NOT NULL,   -- code | guard | contradiction | note
  pr_url              TEXT NOT NULL,
  merged_at           TEXT NOT NULL,
  before_misses       INTEGER NOT NULL,
  before_returns      INTEGER NOT NULL,
  after_misses        INTEGER,         -- null until 30 days after the merge
  after_returns       INTEGER,
  PRIMARY KEY (fleet_id, pr_url)
);

-- Everybody else's Insights week, from the digest's week section: the figures a
-- day's count cannot rebuild (medians, per-level supervisor cost). One row per
-- fleet, replaced and expired with its digest rows. The body is rebuilt field by
-- field on parse, so it holds counts, closed keys and durations and nothing else.
-- → docs/spec/pool.md#the-week
CREATE TABLE IF NOT EXISTS pool_weeks (
  fleet_id  TEXT PRIMARY KEY,
  project   TEXT NOT NULL,
  week_to   TEXT NOT NULL,           -- the end of the seven days it was counted over
  body      TEXT NOT NULL            -- a PoolWeek, as JSON
);

CREATE INDEX IF NOT EXISTS idx_pool_digest_project ON pool_digest_rows(project, day);
`;
