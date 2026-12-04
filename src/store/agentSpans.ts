import type { AgentSpan, AgentStatus } from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/25-insights.md#agent-time

const RUNNING: readonly AgentStatus[] = ['starting', 'running'];

export class AgentSpanStore {
  constructor(private readonly ctx: StoreContext) {}

  reflect(agentId: string, status: AgentStatus, at: string): void {
    if (RUNNING.includes(status)) this.open(agentId, at);
    else this.close(agentId, at);
  }

  open(agentId: string, at: string): void {
    this.ctx
      .prep(`INSERT OR IGNORE INTO agent_spans (agent_id, started_at, ended_at) VALUES (?, ?, NULL)`)
      .run(agentId, at);
  }

  close(agentId: string, at: string): void {
    this.ctx
      .prep(`UPDATE agent_spans SET ended_at = MAX(started_at, ?) WHERE agent_id = ? AND ended_at IS NULL`)
      .run(at, agentId);
  }

  openAgentIds(): string[] {
    const rows = this.ctx.prep(`SELECT agent_id FROM agent_spans WHERE ended_at IS NULL`).all() as Row[];
    return rows.map((r) => r.agent_id);
  }

  list(): AgentSpan[] {
    const rows = this.ctx
      .prep(`SELECT agent_id, started_at, ended_at FROM agent_spans ORDER BY started_at ASC, id ASC`)
      .all() as Row[];
    return rows.map(hydrate);
  }

  listForAgent(agentId: string): AgentSpan[] {
    const rows = this.ctx
      .prep(`SELECT agent_id, started_at, ended_at FROM agent_spans WHERE agent_id = ? ORDER BY started_at ASC, id ASC`)
      .all(agentId) as Row[];
    return rows.map(hydrate);
  }

  firstSpanAt(): string | null {
    const row = this.ctx.prep(`SELECT MIN(started_at) AS at FROM agent_spans`).get() as { at: string | null };
    return row.at;
  }
}

interface Row {
  agent_id: string;
  started_at: string;
  ended_at: string | null;
}

function hydrate(row: Row): AgentSpan {
  return { agentId: row.agent_id, startedAt: row.started_at, endedAt: row.ended_at };
}
