export const TOWN_SCHEMA = `
-- Robot Town (docs/spec/robot-town.md). One town per database. Its absence is what makes the next
-- enabled scan found it.
CREATE TABLE IF NOT EXISTS town (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  founded_at TEXT NOT NULL
);

-- One finished goal, written once and never rewritten: the key is what stops a second scan, or a goal
-- reopened and finished again, paying twice. facts and card are copied because their sources are cleaned
-- up later.
CREATE TABLE IF NOT EXISTS town_goals (
  ref         TEXT PRIMARY KEY,  -- issue:<n>
  number      INTEGER NOT NULL,
  title       TEXT NOT NULL,
  finished_at TEXT NOT NULL,     -- when the tracker said it changed last, on the scan that first saw it finished
  recorded_at TEXT NOT NULL,     -- that scan; the day to pick a small thing is counted from here
  cogs        INTEGER NOT NULL,  -- 0 for a goal from before the town
  free_go     INTEGER NOT NULL,  -- 0/1: it came with a go on the toy machine
  facts       TEXT NOT NULL,     -- JSON TownFacts
  card        TEXT               -- JSON: its postcard as it was sent; null where it sent none
);

-- What a goal with no feature added to the town. Kept when the goal later gains a feature, and not drawn then.
CREATE TABLE IF NOT EXISTS town_things (
  ref   TEXT PRIMARY KEY,
  thing TEXT NOT NULL,
  by    TEXT NOT NULL,           -- you | town
  at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS town_robots (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT NOT NULL,
  trade     TEXT NOT NULL,
  outfit    TEXT NOT NULL,
  joined_at TEXT NOT NULL
);

-- Which robot went out on which task. One robot for a task, ever.
CREATE TABLE IF NOT EXISTS town_jobs (
  task_id    TEXT PRIMARY KEY,
  robot      INTEGER NOT NULL,
  goal       TEXT NOT NULL,      -- issue:<n>
  trade      TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at   TEXT                -- null while it is out
);
CREATE INDEX IF NOT EXISTS town_jobs_goal ON town_jobs (goal);
CREATE INDEX IF NOT EXISTS town_jobs_out ON town_jobs (robot) WHERE ended_at IS NULL;

-- Everything bought or won. The key is what stops a double click buying twice.
CREATE TABLE IF NOT EXISTS town_buys (
  kind TEXT NOT NULL,            -- outfit | toy | theme
  item TEXT NOT NULL,
  cogs INTEGER NOT NULL,
  free INTEGER NOT NULL,         -- 0/1: paid for with a free go
  at   TEXT NOT NULL,
  PRIMARY KEY (kind, item)
);

-- A free go left over once every toy was out, turned into cogs. One row for each.
CREATE TABLE IF NOT EXISTS town_swaps (
  ref  TEXT PRIMARY KEY,         -- the goal whose free go it was
  cogs INTEGER NOT NULL,
  at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS town_islands (
  island TEXT PRIMARY KEY,       -- square | module:<name>
  theme  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS town_roofs (
  feature INTEGER PRIMARY KEY,
  roof    TEXT NOT NULL
);
`;
