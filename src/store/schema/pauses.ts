export const PAUSES_SCHEMA = `
-- Goals and Features an operator has paused (snoozed): work under them is not
-- picked up, their asks leave the queue, and the cockpit draws them dimmed.
-- until is null for a pause that lasts until the operator lifts it; a dated one
-- ends on its own, and its asks coming back to Needs you is the announcement.
--
-- Deliberately not a tracker label. The watch tag says whether an item is the
-- fleet's work at all and cascades onto every child; taking it off a paused
-- Feature would strip the children's tags and lose the operator's own tagging on
-- the way back. A pause leaves every tag exactly as it was.
CREATE TABLE IF NOT EXISTS goal_pauses (
  origin     TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  until      TEXT
);

-- Every stretch a goal was paused, kept after the pause ends, so the asks
-- vital can leave the time out of how long an ask waited.
CREATE TABLE IF NOT EXISTS goal_pause_spans (
  origin     TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at   TEXT
);
CREATE INDEX IF NOT EXISTS idx_goal_pause_spans_origin ON goal_pause_spans(origin);
`;
