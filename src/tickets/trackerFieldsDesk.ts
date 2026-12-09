import { createHash } from 'node:crypto';
import type { ErrorRecorder } from '../errorLog.js';
import { issueOriginNumber, issueOriginRef } from '../issueOrigins.js';
import type { IssueSlotSink, ValueSlot } from '../sink/actionSink.js';
import type { Store } from '../store/store.js';
import { isIssueKey } from '../supervisor/fleet.js';
import { looksFor } from '../supervisor/proofPlans.js';
import { watchVerdict, type WatchVerdictOutcome } from '../supervisor/watch.js';
import type { GoalArrival, GoalEvidence, HumanTask, PlanStatus, ProofPlan, Supervisor } from '../types.js';

// → docs/spec/40-tracker-fields.md#the-desk

const VALUE_SLOTS: readonly ValueSlot[] = [
  'planStatus',
  'proofPlan',
  'proofResults',
  'watchStatus',
  'nextReading',
  'reachedEnvironment',
  'reachedAt',
];

const PLAN_STATUS: Record<PlanStatus, string> = {
  planning: 'Planning',
  awaiting_approval: 'Awaiting Approval',
  active: 'Building',
  complete: 'Done',
  abandoned: 'Abandoned',
};

const WATCH_OUTCOME: Record<WatchVerdictOutcome, string> = {
  proven: 'Proven',
  regressed: 'Regressed',
  not_proven: 'Not Proven',
};

const PROOF_STATUS = { proposed: 'proposed', accepted: 'accepted', sent_back: 'sent back' } as const;

const VERDICT = { pass: 'Pass', fail: 'Fail', unknown: 'Unknown' } as const;

type GoalValues = Partial<Record<ValueSlot, string | null>>;

interface TrackerFieldsDeskDeps {
  store: Store;
  slots: IssueSlotSink;
  errors?: ErrorRecorder;
}

export class TrackerFieldsDesk {
  constructor(private readonly deps: TrackerFieldsDeskDeps) {}

  async run(): Promise<void> {
    const slots = VALUE_SLOTS.filter((slot) => this.deps.slots.canSetIssueSlot(slot));
    if (slots.length === 0) return;
    const { store } = this.deps;
    for (const [goal, values] of goalValues(store)) {
      for (const slot of slots) {
        if (!(slot in values)) continue;
        const value = values[slot] ?? null;
        const hash = valueHash(value);
        if (store.issueComments.slotHash(goal, slot) === hash) continue;
        try {
          await this.deps.slots.setIssueSlot({ number: goal, slot, value });
          store.issueComments.recordSlotWritten(goal, slot, hash);
        } catch (err) {
          this.deps.errors?.record({
            source: 'cycle',
            message: `Could not write ${slot} on #${goal}: ${(err as Error).message}`,
          });
        }
      }
    }
  }
}

function valueHash(value: string | null): string {
  return value === null ? '' : createHash('sha256').update(value).digest('hex');
}

/** Every goal the harness holds something for, with the value of each slot it can say. */
function goalValues(store: Store): Map<number, GoalValues> {
  const goals = new Map<number, GoalValues>();
  const at = (goal: number): GoalValues => {
    let values = goals.get(goal);
    if (values === undefined) goals.set(goal, (values = {}));
    return values;
  };
  for (const plan of store.plans.listPlans()) {
    const goal = issueOriginNumber('root', plan.originRef);
    if (goal !== null) at(goal).planStatus = PLAN_STATUS[plan.status];
  }
  for (const [goal, arrival] of latestArrivals(store)) {
    at(goal).reachedEnvironment = arrival.environment;
    at(goal).reachedAt = arrival.arrivedAt;
  }
  const outcomes = store.humanTasks.listHumanTasksOfKind('outcome');
  for (const supervisor of store.supervisor.list())
    if (isIssueKey(supervisor.goal)) Object.assign(at(supervisor.goal), proofValues(store, supervisor, outcomes));
  return goals;
}

function latestArrivals(store: Store): Map<number, GoalArrival> {
  const latest = new Map<number, GoalArrival>();
  for (const a of store.environments.listGoalArrivals()) {
    const goal = issueOriginNumber('root', a.goalRef);
    if (goal === null) continue;
    const seen = latest.get(goal);
    if (seen === undefined || a.arrivedAt > seen.arrivedAt) latest.set(goal, a);
  }
  return latest;
}

function proofValues(store: Store, supervisor: Supervisor, outcomes: readonly HumanTask[]): GoalValues {
  const { goal } = supervisor;
  const proof = store.supervisor.newestProofPlan(goal);
  const evidence = store.supervisor.listEvidence(goal);
  const verdict = watchVerdict(outcomes, issueOriginRef('root', goal));
  const next = supervisor.status === 'retired' ? undefined : store.supervisor.pendingTimers(goal)[0];
  return {
    proofPlan: proof === null ? null : renderProofPlan(proof),
    proofResults: proof === null && evidence.length === 0 ? null : renderProofResults(proof, evidence),
    watchStatus: watchStatus(verdict?.outcome ?? null, supervisor.watchStartedAt !== null, proof !== null),
    nextReading: verdict === null && next !== undefined ? next.dueAt : null,
  };
}

function watchStatus(outcome: WatchVerdictOutcome | null, started: boolean, planned: boolean): string | null {
  if (outcome !== null) return WATCH_OUTCOME[outcome];
  if (started) return 'Watching';
  return planned ? 'Not Started' : null;
}

function renderProofPlan(plan: ProofPlan): string {
  const lines = [`**Version ${plan.version}, ${PROOF_STATUS[plan.status]}**`, ''];
  for (const item of plan.items) {
    const where = item.environment === undefined ? '' : ` (${item.environment})`;
    const seen = item.seenWhen === undefined ? '' : ` Seen when ${item.seenWhen}.`;
    lines.push(
      `- **${item.id}** (${item.kind}${where}, looks for ${looksFor(item)}): ${item.what}. ` +
        `How: ${item.how}. Passes when ${item.passWhen}.${seen}`,
    );
  }
  lines.push('', `**Done when:** ${plan.doneWhen}`);
  if (plan.cannotCheck !== null) lines.push('', `**Cannot check:** ${plan.cannotCheck}`);
  if (plan.note !== null) lines.push('', `**Note:** ${plan.note}`);
  return lines.join('\n');
}

function renderProofResults(plan: ProofPlan | null, evidence: readonly GoalEvidence[]): string {
  const newest = new Map<string, GoalEvidence>();
  for (const e of evidence) {
    const key = `${e.item}\u0000${e.environment ?? ''}`;
    const seen = newest.get(key);
    if (seen === undefined || e.createdAt > seen.createdAt) newest.set(key, e);
  }
  const rows = [...newest.values()];
  const items = plan?.items.map((i) => i.id) ?? [];
  const order = (id: string): number => (items.includes(id) ? items.indexOf(id) : items.length);
  rows.sort((a, b) => order(a.item) - order(b.item) || a.item.localeCompare(b.item));
  const lines = rows.map((e) => {
    const where = e.environment === null ? '' : ` (${e.environment})`;
    return `- **${e.item}**${where}: ${VERDICT[e.verdict]} — ${e.summary} _(${e.createdAt})_`;
  });
  for (const id of items) if (!rows.some((e) => e.item === id)) lines.push(`- **${id}**: not run yet`);
  return lines.join('\n');
}
