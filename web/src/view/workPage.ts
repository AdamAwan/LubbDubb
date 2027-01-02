import type { CockpitView } from './viewModel.js';
import type { Agent, Issue, OpenPullRequest, Plan, PlanPart } from '../types.js';
import type { NeedRow } from './needsYou.js';
import { goalObligations, reachFields } from './goalPage.js';
import {
  buildGoalTrack,
  closeStage,
  courtStage,
  partsStage,
  planRecordStage,
  validationStage,
  watchStage,
  type CloseInputs,
  type GoalStage,
  type WatchInputs,
} from './goalStages.js';
import type { GoalTrack } from './goalPage.js';
import { goalIssue, goalNumber, goalOfOrigin, goalOfPr, standsFor } from './goalRefs.js';
import { liveParts, PART_GROUP } from './partGroups.js';
import type { PartGroup } from '../types.js';
import { prOnYouReasons } from './needsYouPage.js';
import { PR_REASON_LABEL } from './prsOnYou.js';
import { WORK_IN_FLIGHT } from './pickup.js';

// → docs/spec/needs-you.md#the-line

/** The row that collects what belongs to no goal: ticketless pull requests, and asks raised on none. */
export const NO_GOAL = 'none';

export interface GoalWork {
  ref: string;
  issue: Issue | undefined;
  /** The plan's live parts in plan order; empty with no plan. */
  parts: PlanPart[];
  asks: NeedRow[];
  prs: OpenPullRequest[];
  agents: Agent[];
  /** The agents among them doing intake or planning work, by the station that work stands at. */
  early: { Intake: number; Plan: number };
  holds: Hold[];
  /** Intake → Plan → Build → Validate → Close → Watch; empty on the No goal row. */
  stages: WorkStage[];
}

export interface WorkStage {
  name: 'Intake' | 'Plan' | 'Build' | 'Validate' | 'Close' | 'Watch';
  stage: GoalStage;
  /** `merged/total` on Build where the plan has parts, whatever the reading leads with. */
  count: string | null;
}

interface Hold {
  text: string;
  tone: 'ask' | 'hold';
  /** A blocked part — said on the parts line too, so an open row leaves it out of Held. */
  part: boolean;
}

type Tone = 'ask' | 'hold' | 'done' | 'quiet';

export interface PrReading {
  text: string;
  tone: Tone;
}

export interface WorkPart {
  part: PlanPart;
  pr: OpenPullRequest | undefined;
  reading: PrReading | undefined;
  mark: '✓' | '⏸' | '▶' | '';
  tone: Tone;
}

/** What the snapshot says once, read by every goal: each goal's plan and live parts, stack holds by PR, queue holds by goal, and its close and watch inputs. */
interface WorkIndex {
  partsOf: (ref: string) => PlanPart[];
  planOf: Map<string, Plan>;
  stackHolds: Map<number, string>;
  queueHolds: Map<string, string[]>;
  closeOf: (issue: Issue, ref: string) => CloseInputs;
  watchOf: (ref: string) => WatchInputs;
}

function groupBy<T>(items: readonly T[] | undefined, key: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items ?? []) {
    const list = out.get(key(item)) ?? [];
    list.push(item);
    out.set(key(item), list);
  }
  return out;
}

/** Each goal's live plan parts in plan order — the first plan on a goal, as the goal page reads it. */
function partsByGoal(state: CockpitView['state'], plans: ReadonlyMap<string, Plan>): (ref: string) => PlanPart[] {
  const byPlan = groupBy(liveParts(state.planParts ?? []), (part) => part.planId);
  for (const list of byPlan.values()) list.sort((a, b) => a.seq - b.seq);
  return (ref) => byPlan.get(plans.get(ref)?.id ?? '') ?? [];
}

function indexWork(view: CockpitView): WorkIndex {
  const { state } = view;
  const planOf = new Map<string, Plan>();
  for (const plan of state.plans ?? []) if (!planOf.has(plan.originRef)) planOf.set(plan.originRef, plan);
  const partsOf = partsByGoal(state, planOf);

  const stackHolds = new Map<number, string>();
  for (const stack of state.stacks) {
    const blocked = state.stackLandings.find((l) => l.ref === stack.ref)?.blockedBy;
    if (blocked == null) continue;
    for (const rung of stack.rungs) stackHolds.set(rung.prNumber, `stack can’t land: ${blocked}`);
  }

  const held = view.upNext.flatMap((item) => {
    const goal = item.status === 'dispatching' ? null : goalOfOrigin(state, item.origin);
    return goal === null ? [] : [{ goal, reason: item.reason }];
  });
  const queueHolds = new Map([...groupBy(held, (h) => h.goal)].map(([goal, hs]) => [goal, hs.map((h) => h.reason)]));

  const reach = new Map((state.environmentReach ?? []).map((r) => [r.goalRef, r]));
  const closeOf = (issue: Issue, ref: string): CloseInputs => ({ issue, ...reachFields(reach.get(ref)) });
  const obligations = goalObligations(state.config.environments);
  const windows = groupBy(state.goalWatchWindows, (w) => w.goalRef);
  const signals = groupBy(state.goalWatches, (w) => w.originRef);
  const watchPlans = new Map((state.watchPlans ?? []).map((r) => [r.goalRef, r]));
  const watchOf = (ref: string): WatchInputs => ({
    obligations,
    watches: windows.get(ref) ?? [],
    signals: signals.get(ref) ?? [],
    watchPlan: watchPlans.get(ref) ?? null,
  });
  return { partsOf, planOf, stackHolds, queueHolds, closeOf, watchOf };
}

/** One entry per goal with anything to say: in flight, holding an ask, a pull request or an agent, or named in `watched`. */
export function goalsOfWork(view: CockpitView, watched: Iterable<string> = []): GoalWork[] {
  const { state } = view;
  const index = indexWork(view);
  const byRef = new Map<string, GoalWork>();
  const at = (ref: string | null): GoalWork => {
    const key = ref ?? NO_GOAL;
    let work = byRef.get(key);
    if (work === undefined) {
      work = {
        ref: key,
        issue: ref === null ? undefined : goalIssue(state, ref),
        parts: ref === null ? [] : index.partsOf(ref),
        asks: [],
        prs: [],
        agents: [],
        early: { Intake: 0, Plan: 0 },
        holds: [],
        stages: [],
      };
      byRef.set(key, work);
    }
    return work;
  };
  for (const issue of state.world.issues)
    if (WORK_IN_FLIGHT.has(issue.pickup.status) || waitingStory(issue)) at(`issue:${issue.number}`);
  for (const ref of watched) at(ref);
  for (const row of view.needsYou) at(row.goalRef).asks.push(row);
  for (const pr of state.world.pullRequests) at(goalOfPr(state, pr.number)).prs.push(pr);
  for (const agent of view.live) {
    const origin = standsFor(state, view.taskFor(agent)?.originRef ?? null);
    const goal = goalOfOrigin(state, origin);
    if (goal === null) continue;
    const work = at(goal);
    work.agents.push(agent);
    const early = earlyStation(origin);
    if (early !== null) work.early[early]++;
  }
  const goals = [...byRef.values()];
  for (const work of goals) {
    work.holds = holdsOf(work, index);
    work.stages = stagesOf(work, index);
  }
  return goals.sort(byUrgency);
}

function stagesOf(work: GoalWork, index: WorkIndex): WorkStage[] {
  const { issue } = work;
  if (issue === undefined) return [];
  const track = workTrack(work.parts);
  const count = track.total > 0 ? `${track.merged}/${track.total}` : null;
  return [
    { name: 'Intake', stage: intakeStage(work, issue), count: null },
    { name: 'Plan', stage: planOnly(work, issue, index.planOf.get(work.ref)), count: null },
    { name: 'Build', stage: buildStage(work, issue, track), count },
    { name: 'Validate', stage: validationStage({ issue }), count: null },
    { name: 'Close', stage: closeStage(index.closeOf(issue, work.ref)), count: null },
    { name: 'Watch', stage: watchStage(index.watchOf(work.ref)), count: null },
  ];
}

/** The pickup statuses that hold a goal before its plan: the appraisal and the investigation. */
const INTAKE: ReadonlySet<string> = new Set(['appraisal', 'investigation']);

/** The `issue:<n>:<suffix>` families whose agents work before Build, by the station they stand at. */
const EARLY_FAMILIES: Readonly<Record<string, keyof GoalWork['early']>> = {
  appraisal: 'Intake',
  investigate: 'Intake',
  plan: 'Plan',
};

function earlyStation(origin: string | null): keyof GoalWork['early'] | null {
  const suffix = /^issue:\d+:([^:]+)$/.exec(origin ?? '')?.[1];
  return suffix === undefined ? null : (EARLY_FAMILIES[suffix] ?? null);
}

/** The agents on a goal doing its build or anything after it: not appraising, investigating or planning. */
const builders = (work: GoalWork): number => work.agents.length - work.early.Intake - work.early.Plan;

function intakeStage(work: GoalWork, issue: Issue): GoalStage {
  if (!INTAKE.has(issue.pickup.status) && work.early.Intake === 0)
    return { reading: 'done', tone: 'green', done: null };
  const reading = INTAKE.has(issue.pickup.status) ? (issue.pickup.reasons[0] ?? issue.pickup.status) : 'agent running';
  return { reading, tone: work.agents.length > 0 ? 'blue' : 'grey', done: null };
}

function planOnly(work: GoalWork, issue: Issue, plan: Plan | undefined): GoalStage {
  if (plan === undefined) {
    if (work.early.Plan > 0 || (issue.pickup.status === 'planning' && issue.state === 'open'))
      return { reading: 'being drawn', tone: 'blue', done: null };
    if (work.prs.length > 0 || builders(work) > 0 || issue.delivery != null || issue.state !== 'open')
      return { reading: 'no plan needed', tone: 'green', done: null };
  }
  return (
    planRecordStage(plan ?? null) ?? {
      reading: plan?.status === 'complete' ? 'complete' : 'approved',
      tone: 'green',
      done: null,
    }
  );
}

function buildStage(work: GoalWork, issue: Issue, track: GoalTrack): GoalStage {
  const parts = partsStage(track);
  const court = courtStage(work.prs, parts?.done ?? null);
  if (court !== null) return court;
  if (parts !== null) return parts;
  if (issue.delivery != null || issue.state !== 'open') return { reading: 'delivered', tone: 'green', done: null };
  if (work.prs.length > 0) return { reading: `${work.prs.length} open`, tone: 'blue', done: null };
  if (builders(work) > 0) return { reading: 'being worked', tone: 'blue', done: null };
  return { reading: 'not started', tone: 'grey', done: null };
}

function rank(work: GoalWork): number {
  if (work.ref === NO_GOAL) return 4;
  if (work.issue?.priority != null) return 0;
  if (work.asks.some((a) => a.urgency === 'now')) return 1;
  return work.asks.length > 0 ? 2 : 3;
}

function byUrgency(a: GoalWork, b: GoalWork): number {
  return rank(a) - rank(b) || (goalNumber(a.ref) ?? 0) - (goalNumber(b.ref) ?? 0);
}

/** The pickup statuses of a story with nothing left to do, or that is not a story at all. */
const ENDED: ReadonlySet<string> = new Set(['done', 'retained', 'abandoned', 'delivered', 'container']);

/** An open story under a feature that nothing is moving: drawn on the line so its feature shows why. */
export function waitingStory(issue: Issue | undefined): boolean {
  return (
    issue !== undefined &&
    issue.parent != null &&
    issue.state === 'open' &&
    !ENDED.has(issue.pickup.status) &&
    !WORK_IN_FLIGHT.has(issue.pickup.status)
  );
}

/** In flight by its pickup status, or with a pull request open or an agent on it whatever the status says. */
export function inFlight(work: GoalWork): boolean {
  if (work.ref === NO_GOAL || work.prs.length > 0 || work.agents.length > 0) return true;
  return work.issue !== undefined && WORK_IN_FLIGHT.has(work.issue.pickup.status);
}

/** Why the dispatcher is not working the goal; nothing where its work is over. */
function pickupHolds(work: GoalWork, said: readonly Hold[]): Hold[] {
  const pickup = work.issue?.pickup;
  if (pickup === undefined || inFlight(work) || ENDED.has(pickup.status)) return [];
  const holds = pickup.reasons.map((text): Hold => ({ text, tone: 'hold', part: false }));
  if (pickup.status === 'eligible' && ![...said, ...holds].some((h) => h.tone === 'hold'))
    holds.push({ text: 'ready; not picked up yet', tone: 'hold', part: false });
  return holds;
}

/**
 * Everything standing between the goal and its next step, from every place that knows one: the asks
 * on the operator, a stack that cannot land, a blocked part, and the queue's own reason for holding
 * its work. Each is quoted, never reworded; a reading said twice is said once.
 */
function holdsOf(work: GoalWork, index: WorkIndex): Hold[] {
  const holds: Hold[] = work.asks.map((a) => ({ text: a.summary ?? a.title, tone: 'ask', part: false }));
  for (const pr of work.prs) {
    const stack = index.stackHolds.get(pr.number);
    if (stack !== undefined) holds.push({ text: stack, tone: 'hold', part: false });
  }
  for (const part of work.parts) {
    if (part.status === 'blocked')
      holds.push({ text: `part “${part.slug}”: ${part.blockedReason ?? 'blocked'}`, tone: 'hold', part: true });
  }
  if (work.ref !== NO_GOAL) {
    for (const reason of index.queueHolds.get(work.ref) ?? []) holds.push({ text: reason, tone: 'hold', part: false });
  }
  holds.push(...pickupHolds(work, holds));
  const seen = new Set<string>();
  return holds.filter((h) => {
    if (seen.has(h.text)) return false;
    seen.add(h.text);
    return true;
  });
}

/** A pull request in one reading: why it is on the operator, as Needs you says it, then a red build, then its own first reason. */
export function prReading(pr: OpenPullRequest): PrReading {
  const onYou = prOnYouReasons(pr)[0];
  if (onYou !== undefined) return { text: PR_REASON_LABEL[onYou], tone: 'ask' };
  if (pr.ciStatus === 'failing') return { text: 'CI failing', tone: 'hold' };
  return { text: pr.attention.reasons[0] ?? pr.attention.status, tone: 'quiet' };
}

const GROUP_MARK: Record<PartGroup, WorkPart['mark']> = { merged: '✓', held: '⏸', now: '▶', waiting: '' };

/** The plan's live parts in plan order, each with its open pull request and how it reads. */
export function workParts(parts: readonly PlanPart[], prs: readonly OpenPullRequest[]): WorkPart[] {
  const byNumber = new Map(prs.map((pr) => [pr.number, pr]));
  return parts.map((part) => {
    const pr = part.prNumber === null ? undefined : byNumber.get(part.prNumber);
    const reading = pr === undefined ? undefined : prReading(pr);
    const group = PART_GROUP[part.status];
    const mark = group === null || group === 'waiting' ? (pr === undefined ? '' : '▶') : GROUP_MARK[group];
    const tone: Tone =
      part.status === 'blocked' ? 'hold' : reading !== undefined ? reading.tone : mark === '✓' ? 'done' : 'quiet';
    return { part, pr, reading, mark, tone };
  });
}

/** The plan's progress track, read off its live parts without building the goal page. */
function workTrack(parts: readonly PlanPart[]): GoalTrack {
  return buildGoalTrack(
    parts.flatMap((part) => {
      const group = PART_GROUP[part.status];
      return group === null ? [] : [{ group }];
    }),
  );
}
