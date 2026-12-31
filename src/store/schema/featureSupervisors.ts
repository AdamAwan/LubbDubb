export const FEATURE_SUPERVISORS_SCHEMA = `
-- Which supervisor rows are a feature's, keyed by the Feature work item. → docs/spec/feature-supervisor.md
CREATE TABLE IF NOT EXISTS feature_supervisors (
  feature    INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL
);

-- The feature each supervised goal belongs to, as last answered; feature null is none.
CREATE TABLE IF NOT EXISTS feature_goals (
  goal     INTEGER PRIMARY KEY,
  feature  INTEGER,
  asked_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS feature_goals_feature ON feature_goals (feature);

-- What a feature supervisor told a goal's planner before it planned. → docs/spec/feature-supervisor.md#the-brief
CREATE TABLE IF NOT EXISTS feature_briefs (
  goal     INTEGER PRIMARY KEY,
  feature  INTEGER NOT NULL,
  status   TEXT NOT NULL,             -- due | waiting | given | passed
  brief    TEXT,
  waits_on TEXT,                      -- waiting: the card, or the question to its module, the brief waits on
  at       TEXT NOT NULL
);

-- A goal's question, put to its feature supervisor before the operator.
-- → docs/spec/feature-supervisor.md#questions
CREATE TABLE IF NOT EXISTS feature_questions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  feature       INTEGER NOT NULL,
  goal          INTEGER NOT NULL,
  prompt        TEXT NOT NULL,
  options       TEXT,
  recommend     TEXT,
  reason        TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'open',
  answer        TEXT,
  escalation_id TEXT,
  created_at    TEXT NOT NULL,
  settled_at    TEXT,
  situation     TEXT,  -- what the issue is, as the goal's supervisor said
  expected      TEXT,  -- what the operator must do, as it said
  operator_only INTEGER, -- 1 where the goal said only the operator can settle it
  recommend_why TEXT,    -- why the asker recommends its pick
  worker        TEXT,    -- JSON: the agent's ask or block, where an agent asked it
  worker_agent  TEXT,    -- the agent waiting on it
  worker_open   INTEGER, -- 1 until it is answered, put to the operator or withdrawn, wherever it waits
  worker_answer TEXT     -- what was said to the agent
);

-- Every ruling a feature supervisor settled on a plan or its whole, kept when a replan overwrites
-- plans.feature_review or feature_check. → docs/spec/insights.md#what-the-feature-layer-adds
CREATE TABLE IF NOT EXISTS feature_rulings (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id  TEXT NOT NULL,
  which    TEXT NOT NULL,             -- review | check
  status   TEXT NOT NULL,             -- endorsed | concerns | sent_back | aligned | misaligned | passed | none
  at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS feature_rulings_at ON feature_rulings (at);
CREATE INDEX IF NOT EXISTS feature_questions_open ON feature_questions (feature, id) WHERE status = 'open';
`;
