export const MODULE_SUPERVISORS_SCHEMA = `
-- Each module a project's extension named. Its supervisor's row in every supervisor table is -id,
-- so it never meets a tracker item's number or the fleet's 0. → docs/spec/module-supervisor.md
CREATE TABLE IF NOT EXISTS modules (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  doc        TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- The module each feature supervisor's feature belongs to, as last answered; module null is none.
CREATE TABLE IF NOT EXISTS module_features (
  feature  INTEGER PRIMARY KEY,
  module   INTEGER,
  asked_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS module_features_module ON module_features (module);

-- The module a goal with no Feature was placed in, by name, as last answered; null is none. Read by the
-- cockpit's line alone. → docs/spec/module-supervisor.md#a-goal-with-no-feature
CREATE TABLE IF NOT EXISTS module_goals (
  goal     INTEGER PRIMARY KEY,
  module   TEXT,
  asked_at TEXT NOT NULL
);

-- A question a feature supervisor put to its module supervisor before the operator; goal null is the feature's own.
-- → docs/spec/module-supervisor.md#questions
CREATE TABLE IF NOT EXISTS module_questions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  module        INTEGER NOT NULL,
  feature       INTEGER NOT NULL,
  goal          INTEGER,
  prompt        TEXT NOT NULL,
  options       TEXT,
  recommend     TEXT,
  reason        TEXT NOT NULL,
  note          TEXT,
  status        TEXT NOT NULL DEFAULT 'open',
  answer        TEXT,
  escalation_id TEXT,
  created_at    TEXT NOT NULL,
  settled_at    TEXT,
  gap_label     TEXT,  -- the feature's gap label when it passed the question up → docs/spec/insights.md#labels
  gap_line      TEXT,
  gap_source    TEXT,  -- the feature's gap source, where it gave one
  from_question INTEGER, -- the goal's feature_questions row it was passed up from
  situation     TEXT,  -- what the issue is, as the asker said
  expected      TEXT,  -- what the operator must do, as it said
  recommend_why TEXT,  -- why the asker recommends its pick
  from_worker   INTEGER -- 1 where one of the goal's agents asked it, not its supervisor
);
CREATE INDEX IF NOT EXISTS module_questions_open ON module_questions (module, id) WHERE status = 'open';
`;
