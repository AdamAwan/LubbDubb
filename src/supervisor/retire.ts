import { issueOriginRef } from '../issueOrigins.js';
import type { WorldSnapshot } from '../types.js';
import type { SupervisorDeps } from './deps.js';

// → docs/spec/02-supervisor.md#life

function owed(deps: SupervisorDeps, goal: number): string | null {
  const store = deps.store;
  if (store.supervisor.undeliveredEvents(goal).some((e) => !e.held)) return 'news it has not yet read';
  if (store.supervisor.countPendingPicks(goal) > 0) return 'a pick still waiting';
  const origin = issueOriginRef('root', goal);
  const closeOut = store.humanTasks
    .listHumanTasksOfKind('close_out')
    .some((t) => t.status === 'open' && t.originRef === origin);
  return closeOut ? 'an open close-out' : null;
}

export function retireIfDone(deps: SupervisorDeps, world: Pick<WorldSnapshot, 'issues'>, goal: number): boolean {
  const issue = world.issues.find((i) => i.number === goal);
  if (issue?.state !== 'closed') return false;
  if (owed(deps, goal) !== null) return false;
  deps.feed.append({
    goal,
    wakeId: null,
    kind: 'decided',
    text: `retired: #${goal} is closed and nothing more is owed on it`,
  });
  deps.store.supervisor.retire(goal);
  return true;
}
