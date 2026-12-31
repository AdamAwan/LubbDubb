export const STEP_INS_SCHEMA = `
-- Each time the operator had to step in, and what was done so it is not needed again. Its cause is a
-- label use on the same subject. → docs/spec/step-ins.md
CREATE TABLE IF NOT EXISTS step_ins (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  owner     INTEGER NOT NULL,
  goal      INTEGER,
  kind      TEXT NOT NULL,           -- corrected | answered | answered_first | note | typed
  subject   TEXT NOT NULL UNIQUE,
  asked     TEXT,
  said      TEXT NOT NULL,
  at        TEXT NOT NULL,
  fix_how   TEXT,                    -- suggested | notes | operator
  fix_line  TEXT,
  fixed_at  TEXT
);
CREATE INDEX IF NOT EXISTS step_ins_at ON step_ins (at);
CREATE INDEX IF NOT EXISTS step_ins_owner ON step_ins (owner, at);
`;
