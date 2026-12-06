import { DESK_SETTLED, deskSettled } from '../benchSettlement.js';
import { issueOriginNumber, issueOriginRef } from '../issueOrigins.js';
import type { HumanTask, Issue, Plan } from '../types.js';

// → docs/spec/20-validation.md#a-goal-nobody-assessed

type UnassessedStep =
  | { kind: 'file'; originRef: string; title: string; detail: string }
  | { kind: 'settle'; taskId: string; status: 'done'; resolution: string }
  | { kind: 'reopen'; taskId: string; detail: string };

/** The row's title, and the key `recordHumanTask` dedups on, so it carries no count. */
function unassessedTitle(issue: number): string {
  return `#${issue} finished without being assessed`;
}

/** One row per goal whose plan finished while its ticket is open but carries no watch tag. */
export function unassessedGoalFindings(input: {
  plans: readonly Plan[];
  /** Origins holding any verdict: a delivery, a shortfall or a conclusion. */
  assessed: ReadonlySet<string>;
  issues: readonly Issue[];
  watched: (issue: Issue) => boolean;
  existing: readonly HumanTask[];
}): UnassessedStep[] {
  const issues = new Map(input.issues.map((i) => [i.number, i]));
  const rows = new Map(input.existing.map((t) => [`${t.originRef ?? ''} ${t.title}`, t]));
  const owed = new Set<string>();
  const steps: UnassessedStep[] = [];

  for (const plan of input.plans) {
    if (plan.status !== 'complete' || input.assessed.has(plan.originRef)) continue;
    const number = issueOriginNumber('root', plan.originRef);
    if (number === null) continue;
    const issue = issues.get(number);
    if (!issue || issue.state !== 'open' || input.watched(issue)) continue;
    const originRef = issueOriginRef('root', number);
    const title = unassessedTitle(number);
    const key = `${originRef} ${title}`;
    owed.add(key);
    const detail = unassessedDetail(issue);
    const existing = rows.get(key);
    if (existing && existing.status !== 'open') {
      if (deskSettled(existing)) steps.push({ kind: 'reopen', taskId: existing.id, detail });
      continue;
    }
    steps.push({ kind: 'file', originRef, title, detail });
  }

  for (const task of input.existing) {
    if (task.status !== 'open' || owed.has(`${task.originRef ?? ''} ${task.title}`)) continue;
    steps.push({
      kind: 'settle',
      taskId: task.id,
      status: 'done',
      resolution: DESK_SETTLED + settledBecause(task, input),
    });
  }
  return steps;
}

function settledBecause(task: HumanTask, input: Parameters<typeof unassessedGoalFindings>[0]): string {
  if (task.originRef !== null && input.assessed.has(task.originRef)) return 'the goal has been assessed';
  const number = issueOriginNumber('root', task.originRef);
  const issue = number === null ? undefined : input.issues.find((i) => i.number === number);
  if (issue && issue.state === 'open' && input.watched(issue)) return 'the ticket carries the watch tag again';
  return 'the ticket is closed';
}

function unassessedDetail(issue: Issue): string {
  return [
    `The plan for **${issue.title}** (#${issue.number}) finished, but the ticket no longer carries the watch tag, ` +
      'so the assessor never read it. It has no verdict and no check set: nothing will validate it on any environment.',
    '',
    '**Watch** it again and the assessor runs on the next cycle and writes its checks. **Dismiss** says you have ' +
      'checked it yourself, or it does not need checking.',
  ].join('\n');
}
