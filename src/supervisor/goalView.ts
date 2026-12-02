import type { EnvironmentConfig } from '../environments/policy.js';
import { issueOriginRef, issueSubtreeNumber } from '../issueOrigins.js';
import { readGoalRecord } from '../mcp/goalRecordRead.js';
import { prView } from '../mcp/worldRead.js';
import type { Store } from '../store/store.js';
import { isActiveTask } from '../tasks.js';
import { prGoals } from './sources.js';
import type { Escalation, WorldSnapshot } from '../types.js';

// → docs/spec/02-supervisor.md#tools

function goalPrs(store: Store, world: WorldSnapshot, goal: number): Record<string, unknown>[] {
  const goalOf = prGoals(store, world);
  return [...world.pullRequests, ...(world.closedPullRequests ?? [])]
    .filter((pr) => goalOf(pr.number) === goal)
    .map((pr) => prView(pr, world));
}

function onGoal(store: Store, goal: number, e: Escalation): boolean {
  const card = (e.context as { supervisor?: { goal?: unknown } }).supervisor;
  if (card?.goal === goal) return true;
  const task = e.taskId === null ? null : store.tasks.getTask(e.taskId);
  return issueSubtreeNumber(task?.originRef ?? e.context.originRef ?? null) === goal;
}

/** The goal as the harness holds it, for a supervisor's `goal_read`. */
export function supervisorGoalView(
  deps: { store: Store; environments: readonly EnvironmentConfig[] },
  goal: number,
): Record<string, unknown> {
  const { store } = deps;
  const record = readGoalRecord(deps, goal);
  const world = store.world.getWorldBaseline();
  const prs = world === null ? [] : goalPrs(store, world, goal);
  const workers = store.tasks
    .listGoalTasks(
      issueOriginRef('root', goal),
      prs.map((p) => String(p.ref)),
    )
    .filter(isActiveTask)
    .map((t) => ({ taskId: t.id, title: t.title, rule: t.rule ?? null, status: t.status, agentId: t.agentId }));
  const asks = store.escalations
    .listOpenEscalations()
    .filter((e) => onGoal(store, goal, e))
    .map((e) => ({ id: e.id, type: e.type, prompt: e.prompt, createdAt: e.createdAt }));
  return {
    ...(record.ok ? record.view : { issue: { number: goal }, note: record.error }),
    pullRequests: prs,
    workers,
    openAsks: asks,
  };
}
