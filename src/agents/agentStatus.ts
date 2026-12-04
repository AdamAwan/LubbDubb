import type { Store } from '../store/store.js';
import type { Agent } from '../types.js';

// → docs/spec/25-insights.md#agent-time

type AgentPatch = Partial<Pick<Agent, 'status' | 'pid' | 'waitingReason' | 'endedAt'>>;

/** Writes the agent row and moves its agent-time span with the status: running opens one, anything else closes it. */
export function updateAgent(store: Store, id: string, patch: AgentPatch): void {
  store.agents.updateAgent(id, patch);
  if (patch.status !== undefined) store.agentSpans.reflect(id, patch.status, patch.endedAt ?? new Date().toISOString());
}

export function createAgent(store: Store, input: Parameters<Store['agents']['createAgent']>[0]): Agent {
  const agent = store.agents.createAgent(input);
  store.agentSpans.reflect(agent.id, agent.status, agent.startedAt);
  return agent;
}
