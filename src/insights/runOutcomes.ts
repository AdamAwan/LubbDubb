import type { Agent, AgentStatus } from '../types.js';

// → docs/spec/18-observability.md

type RunOutcome = Extract<AgentStatus, 'done' | 'failed' | 'crashed' | 'killed' | 'interrupted'>;

const OUTCOME_ORDER: readonly RunOutcome[] = ['done', 'failed', 'crashed', 'killed', 'interrupted'];

const LOST: readonly RunOutcome[] = ['failed', 'crashed'];

export interface RunTally {
  settled: number;
  live: number;
  completed: number;
  lost: number;
  stopped: number;
  completionRate: number | null;
}

function outcomeOf(status: AgentStatus): RunOutcome | null {
  return OUTCOME_ORDER.includes(status as RunOutcome) ? (status as RunOutcome) : null;
}

export function tallyRunOutcomes(agents: readonly Agent[]): RunTally {
  const tally: RunTally = { settled: 0, live: 0, completed: 0, lost: 0, stopped: 0, completionRate: null };
  for (const agent of agents) {
    const outcome = outcomeOf(agent.status);
    if (outcome === null) {
      tally.live += 1;
      continue;
    }
    tally.settled += 1;
    if (outcome === 'done') tally.completed += 1;
    else if (LOST.includes(outcome)) tally.lost += 1;
    else tally.stopped += 1;
  }
  tally.completionRate = tally.settled > 0 ? tally.completed / tally.settled : null;
  return tally;
}
