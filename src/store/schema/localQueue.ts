export const LOCAL_QUEUE_SCHEMA = `
-- The queue in front of the machine's one dev environment (see LocalQueueStore).
-- One row per request, kept after it settles so the cockpit can show what ran.
-- position orders the open rows; the environment supervisor rewrites it.
CREATE TABLE IF NOT EXISTS local_queue (
  id            TEXT PRIMARY KEY,
  goal          INTEGER NOT NULL,
  kind          TEXT NOT NULL,       -- test | preview | look
  items         TEXT NOT NULL,       -- JSON array of proof plan item ids
  ref           TEXT NOT NULL,
  asked_by      TEXT NOT NULL,       -- supervisor | harness | operator
  why           TEXT NOT NULL,
  position      INTEGER NOT NULL,
  order_reason  TEXT,
  status        TEXT NOT NULL,
  commit_sha    TEXT,                -- what ran: the head with the integration tip merged in
  head_sha      TEXT,
  integration_sha TEXT,
  kills         INTEGER NOT NULL DEFAULT 0,
  steps         TEXT NOT NULL DEFAULT '[]',
  requested_at  TEXT NOT NULL,
  started_at    TEXT,
  dispatched_at TEXT,
  ended_at      TEXT,
  end_reason    TEXT,
  limit_hit     TEXT,                -- start | run | stall, when a hard limit killed it
  run_id        TEXT,                -- the run's own id: the worker's origin, the capture folder
  show          TEXT                 -- a preview's flow to drive, when the operator asked for it
);

CREATE INDEX IF NOT EXISTS idx_local_queue_status ON local_queue(status);
`;
