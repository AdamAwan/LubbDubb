export const APP_ERROR_TICKETS_SCHEMA = `
-- What the tracker held under an app error key when it was last searched
-- (docs/spec/app-errors.md#the-tracker-lock). One row per key, replaced by each
-- search. A cache for the Errors tab, never a lock of its own: every press searches
-- again before it files. status: none | open | closed | unknown.
CREATE TABLE IF NOT EXISTS app_error_tickets (
  error_key  TEXT PRIMARY KEY,
  status     TEXT NOT NULL,
  ticket_ref TEXT,
  closed_at  TEXT,
  tickets    INTEGER NOT NULL DEFAULT 0,
  detail     TEXT,
  checked_at TEXT NOT NULL
);

-- An operator's "Not it": this error was not caused by this goal
-- (docs/spec/app-errors.md#not-it). Read by no rule.
CREATE TABLE IF NOT EXISTS app_error_dismissals (
  error_key    TEXT NOT NULL,
  goal_ref     TEXT NOT NULL,
  dismissed_at TEXT NOT NULL,
  PRIMARY KEY (error_key, goal_ref)
);

-- An operator's Snooze or Ignore: the error under a key is muted on every goal and
-- environment until its until, or for good where it is null
-- (docs/spec/app-errors.md#snooze-and-ignore). Read by no rule.
CREATE TABLE IF NOT EXISTS app_error_snoozes (
  error_key  TEXT PRIMARY KEY,
  until      TEXT,
  snoozed_at TEXT NOT NULL
);
`;
