import { issueOriginRef } from '../issueOrigins.js';
import type { WorldSnapshot } from '../types.js';
import type { SupervisorDeps } from './deps.js';
import { moduleIdOf } from './module/moduleKey.js';
import { liveFeaturesOf, moduleFor } from './module/modules.js';
import { forwardModuleQuestion } from './module/questions.js';

// → docs/spec/02-supervisor.md#life, docs/spec/24-module-supervisor.md#one-more-supervisor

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

/** A module supervisor with no live feature left is retired, its open questions passed to the operator first. */
export function retireModuleIfEmpty(deps: SupervisorDeps, key: number): boolean {
  const { store, config } = deps;
  if (!config.supervisor.feature || !config.supervisor.module) return false;
  if (liveFeaturesOf(deps, key).length > 0 || store.supervisor.undeliveredEvents(key).length > 0) return false;
  const name = moduleFor(deps, key)?.name ?? `module ${moduleIdOf(key)}`;
  for (const q of store.modules.openQuestions(moduleIdOf(key)))
    forwardModuleQuestion(deps, q, `its module supervisor was retired: no live feature is left in ${name}`);
  deps.feed.append({
    goal: key,
    wakeId: null,
    kind: 'decided',
    text: `retired: no live feature is left in module ${name}`,
  });
  store.supervisor.retire(key);
  return true;
}
