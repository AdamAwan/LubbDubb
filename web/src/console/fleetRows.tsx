import type { CockpitView } from '../view/viewModel.js';
import type { Agent } from '../types.js';

// → docs/spec/17-cockpit.md

/** The lamp modifier an agent's status earns. */
export function agentLamp(agent: Agent, view: CockpitView): string {
  if (view.escalationByAgent.has(agent.id)) return 'cn-lamp-ask';
  if (agent.endedAt !== null) return 'cn-off';
  return agent.status === 'waiting' ? 'cn-wait' : 'cn-run';
}
