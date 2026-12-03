import { landedCommits } from '../environments/landings.js';
import { issueOriginNumber, issueOriginRef } from '../issueOrigins.js';
import type { GoalArrival, GoalLanding } from '../types.js';
import type { SupervisorDeps } from './deps.js';
import { tellModuleOfGoal } from './module/modules.js';

// → docs/spec/04-post-merge.md#arrival

interface ArrivedEvent {
  goal: number;
  summary: string;
  payload: { environment: string; arrivedAt: string; commits: string[] };
  dedupeKey: string;
}

function arrivedEvents(input: {
  arrivals: readonly GoalArrival[];
  landings: readonly GoalLanding[];
  goals: ReadonlySet<number>;
}): ArrivedEvent[] {
  const out: ArrivedEvent[] = [];
  for (const arrival of input.arrivals) {
    const goal = issueOriginNumber('root', arrival.goalRef);
    if (goal === null || !input.goals.has(goal)) continue;
    out.push({
      goal,
      summary: `reached ${arrival.environment}`,
      payload: {
        environment: arrival.environment,
        arrivedAt: arrival.arrivedAt,
        commits: landedCommits(input.landings, arrival.goalRef),
      },
      dedupeKey: `arrived:${goal}:${arrival.environment}`,
    });
  }
  return out;
}

export function enqueueArrivals(
  deps: Pick<SupervisorDeps, 'store' | 'config' | 'events'>,
  enqueued: Set<string>,
): void {
  const { store, events } = deps;
  const goals = new Set(store.supervisor.list().map((s) => s.goal));
  if (goals.size === 0) return;
  const arrivals = store.environments.listGoalArrivals();
  const fresh = arrivals.filter((a) => !enqueued.has(`${a.goalRef} ${a.environment}`));
  if (fresh.length === 0) return;
  const landings = store.environments.listGoalLandings();
  for (const event of arrivedEvents({ arrivals: fresh, landings, goals })) {
    events.enqueue({ kind: 'arrived', ...event });
    tellModuleOfGoal(deps, event.goal, { kind: 'arrived', ...event });
    enqueued.add(`${issueOriginRef('root', event.goal)} ${event.payload.environment}`);
  }
}
