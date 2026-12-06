export const AGENT_SPANS_SCHEMA = `
-- Each stretch an agent ran: opened when it starts or resumes, closed when it parks, ends or the
-- harness stops. Agent time is the sum of these. → docs/spec/25-insights.md#agent-time
CREATE TABLE IF NOT EXISTS agent_spans (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id   TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at   TEXT
);
CREATE INDEX IF NOT EXISTS agent_spans_agent ON agent_spans (agent_id);
CREATE INDEX IF NOT EXISTS agent_spans_started ON agent_spans (started_at);
CREATE UNIQUE INDEX IF NOT EXISTS agent_spans_open ON agent_spans (agent_id) WHERE ended_at IS NULL;
`;
