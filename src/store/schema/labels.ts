export const LABELS_SCHEMA = `
-- Labels beyond the core list and the project's: proposals, and the overseer's decision on each.
-- → docs/spec/25-insights.md#labels
CREATE TABLE IF NOT EXISTS labels (
  question    TEXT NOT NULL,
  name        TEXT NOT NULL,
  status      TEXT NOT NULL,
  folds_into  TEXT,
  line        TEXT,
  proposed_by TEXT,
  proposed_at TEXT,
  decided_at  TEXT,
  PRIMARY KEY (question, name)
);
-- One label per labelled decision; a relabel replaces it. → docs/spec/25-insights.md#labels
CREATE TABLE IF NOT EXISTS label_uses (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  label    TEXT NOT NULL,
  line     TEXT NOT NULL,
  goal     INTEGER,
  subject  TEXT NOT NULL,
  at       TEXT NOT NULL,
  by       TEXT NOT NULL,
  UNIQUE (question, subject)
);
CREATE INDEX IF NOT EXISTS label_uses_at ON label_uses (at);
CREATE INDEX IF NOT EXISTS label_uses_label ON label_uses (question, label);
`;
