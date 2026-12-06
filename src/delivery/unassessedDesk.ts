import type { ErrorRecorder } from '../errorLog.js';
import type { Store } from '../store/store.js';
import type { Issue, WorldSnapshot } from '../types.js';
import { unassessedGoalFindings } from './unassessedGoals.js';

// → docs/spec/20-validation.md#a-goal-nobody-assessed

interface UnassessedDeskDeps {
  store: Store;
  watched: (issue: Issue) => boolean;
  errors?: ErrorRecorder;
}

/** One "Needs you" row per finished goal the assessor will never read. */
export class UnassessedGoalDesk {
  constructor(private readonly deps: UnassessedDeskDeps) {}

  /** @public the pass the pulse runs below `unwatchedChildren` */
  run(world: WorldSnapshot): void {
    const { store, errors } = this.deps;
    try {
      if (world.issues.length === 0) return;
      const assessed = new Set<string>([
        ...store.verdicts.listDeliveries().map((v) => v.originRef),
        ...store.verdicts.listShortfalls().map((v) => v.originRef),
        ...store.verdicts.listIssueConclusions().map((v) => v.originRef),
      ]);
      const steps = unassessedGoalFindings({
        plans: store.plans.listPlans(),
        assessed,
        issues: world.issues,
        watched: this.deps.watched,
        existing: store.humanTasks.listHumanTasksOfKind('unassessed'),
      });
      for (const step of steps) {
        if (step.kind === 'file')
          store.humanTasks.recordHumanTask({
            title: step.title,
            detail: step.detail,
            originRef: step.originRef,
            kind: 'unassessed',
            agentId: null,
            taskId: null,
          });
        else if (step.kind === 'reopen') store.humanTasks.reopenHumanTask(step.taskId, step.detail);
        else store.humanTasks.settleHumanTask(step.taskId, step.status, step.resolution);
      }
    } catch (err) {
      errors?.record({
        source: 'cycle',
        message: `filing unassessed-goal findings failed: ${(err as Error).message}`,
      });
    }
  }
}
