export const AUTONOMY_SCHEMA = `
-- Each turn of a sign-off switch, append-only: the newest row per kind and sign-off is its state,
-- and no row means ask. by is operator | harness; the harness only ever writes ask.
-- → docs/spec/autonomy.md#the-record
CREATE TABLE IF NOT EXISTS autonomy_switches (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  kind     TEXT NOT NULL,
  sign_off TEXT NOT NULL,
  state    TEXT NOT NULL,
  by       TEXT NOT NULL,
  reason   TEXT,
  at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS autonomy_switches_kind ON autonomy_switches (kind, sign_off, id);

-- Each sign-off a switch let through without a click; ref names what it settled, once.
-- → docs/spec/autonomy.md#the-spot-check
CREATE TABLE IF NOT EXISTS autonomy_passes (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  kind         TEXT NOT NULL,
  sign_off     TEXT NOT NULL,
  goal         INTEGER NOT NULL,
  ref          TEXT NOT NULL UNIQUE,
  note         TEXT NOT NULL,
  at           TEXT NOT NULL,
  sent_back_at TEXT
);
CREATE INDEX IF NOT EXISTS autonomy_passes_at ON autonomy_passes (at);

-- When the operator last spot-checked, and when the spot-check card was last raised.
CREATE TABLE IF NOT EXISTS autonomy_marks (
  name TEXT PRIMARY KEY,
  at   TEXT NOT NULL
);
`;
