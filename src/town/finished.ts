import { deliveryHold, deliverySignalQuery } from '../delivery/delivery.js';
import { resolveIssueConclusion } from '../issueConclusion.js';
import type { Store } from '../store/store.js';
import type { Issue, IssueRun } from '../types.js';

// → docs/spec/robot-town.md#a-finished-goal

export interface FinishedGoal {
  ref: string;
  number: number;
  title: string;
  finishedAt: string;
  startedAt: string;
}

export interface FinishedPolicy {
  pickupStates?: string[];
  /** The work item types that hold goals rather than being one. */
  containerTypes: readonly string[];
}

/** The goals worked here that the tracker closed and nothing says are unfinished, past the ones in `known`. Oldest first. */
export function finishedGoals(store: Store, policy: FinishedPolicy, known: ReadonlySet<string>): FinishedGoal[] {
  const fresh = store.runs.listIssueRuns().filter((run) => run.outcome !== 'abandoned' && !known.has(run.originRef));
  if (fresh.length === 0) return [];
  const live = new Set((store.world.getWorldBaseline()?.issues ?? []).map((issue) => issue.number));
  const gone = fresh.filter((run) => !live.has(run.issueNumber) && !store.features.isFeature(run.issueNumber));
  const tickets = new Map(store.tickets.readTrackerItems(gone.map((r) => r.issueNumber)).map((t) => [t.number, t]));
  return gone
    .flatMap((run): FinishedGoal[] => {
      const ticket = tickets.get(run.issueNumber);
      if (ticket?.state !== 'closed' || !judgedDone(store, run, policy)) return [];
      if (ticket.issueType !== null && policy.containerTypes.includes(ticket.issueType)) return [];
      return [
        {
          ref: run.originRef,
          number: run.issueNumber,
          title: run.title,
          finishedAt: ticket.changedAt,
          startedAt: run.startedAt,
        },
      ];
    })
    .sort((a, b) => a.finishedAt.localeCompare(b.finishedAt) || a.number - b.number);
}

function judgedDone(store: Store, run: IssueRun, policy: FinishedPolicy): boolean {
  const ref = run.originRef;
  const plan = store.plans.getPlanByOrigin(ref);
  const { verdict } = resolveIssueConclusion(
    store.verdicts.getIssueConclusion(ref),
    plan,
    plan === null ? [] : store.plans.listPlanParts(plan.id),
    store.verdicts.getShortfall(ref),
  );
  if (verdict === 'more_work') return false;
  return verdict === 'done' || deliveryStands(store, run, policy);
}

function deliveryStands(store: Store, run: IssueRun, policy: FinishedPolicy): boolean {
  const delivery = store.verdicts.getDelivery(run.originRef);
  if (delivery === null) return false;
  const query = deliverySignalQuery([delivery]);
  const issue: Issue = {
    id: `issue-${String(run.issueNumber)}`,
    number: run.issueNumber,
    title: run.title,
    body: run.body,
    labels: run.labels,
    state: 'closed',
    linkedPrNumber: run.linkedPrNumber,
    ...(run.workItemState === null ? {} : { workItemState: run.workItemState }),
  };
  const signals = query === null ? [] : store.world.listWorldEventsSince(query.since, query.refs);
  return deliveryHold(delivery, issue, { pickupStates: policy.pickupStates, signals }) !== null;
}
