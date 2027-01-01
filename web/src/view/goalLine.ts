import type { CockpitView } from './viewModel.js';
import { isUrgent, type NeedRow } from './needsYou.js';
import { goalsOfWork, inFlight, waitingStory, workParts, NO_GOAL, type GoalWork, type WorkStage } from './workPage.js';
import { standsFor } from './goalRefs.js';
import { robotJob, type RobotJob } from './robots.js';
import type { Agent } from '../types.js';
import { plural } from './plural.js';
import { prGates, type PrGates } from './prGates.js';
import { releaseWatches, type ReleaseWatch } from './releaseWatch.js';

// → docs/spec/needs-you.md#the-line

export const LINE_STATIONS = ['Intake', 'Plan', 'Build', 'Review', 'Validate', 'Close', 'Watch'] as const;

/** Where a goal's parts fork from its own track. */
export const LINE_PLAN = 1;
const BUILD = 2;
const REVIEW = 3;
/** Where a goal's parts rejoin its own track. */
export const LINE_JOIN = 4;
export const LINE_WATCH = LINE_STATIONS.length - 1;

const STATION_OF: Record<WorkStage['name'], number> = {
  Intake: 0,
  Plan: LINE_PLAN,
  Build: BUILD,
  Validate: LINE_JOIN,
  Close: 5,
  Watch: LINE_WATCH,
};

type TrainState = 'stopped' | 'moving' | 'watching' | 'waiting' | 'done' | 'snoozed';

export interface LineTrain {
  key: string;
  label: string;
  at: number;
  state: TrainState;
  asks: NeedRow[];
  /** The agents out on this train, by id. */
  working: string[];
  /** What each of them is doing, in the same order; null where its origin does not say. */
  jobs: (RobotJob | null)[];
  /** A part's pull request as a `pr:<n>` ref; null on a goal's own train and on a part with none. */
  pr: string | null;
  /** The part's pull request's CI, review and comments gates; null where there is no open pull request. */
  gates: PrGates | null;
}

export interface LineGoal extends LineTrain {
  ref: string;
  /** Empty unless the plan has at least two live parts. */
  parts: LineTrain[];
  /** Whether any train of the goal, its own or a part's, is stopped on an ask. */
  stopped: boolean;
  /** How many agents are out on the goal. */
  agents: number;
  /** Whether any of its asks, its own or a part's, is urgent. */
  urgent: boolean;
  /** Whether the operator has marked the goal a priority. */
  priority: boolean;
  /** The operator's snooze on the goal, its own or its feature's; null when none. → docs/spec/snooze.md#on-the-line */
  snoozed: { until: string | null } | null;
  /** The asks the snooze took out of the queue, which the line still counts. */
  snoozedAsks: NeedRow[];
  /** What holds the goal besides its asks, quoted as the place that knows it says it. */
  held: string[];
  /** What the goal has cost so far, in US dollars, or null where nothing is recorded. */
  spend: number | null;
  /** The feature the goal's story sits under, or null where it has none. */
  feature: { number: number; title: string } | null;
  /** The module that feature is in; with no feature, the module the goal itself was placed in; null where none. */
  module: string | null;
  /** A story under its feature that nothing is moving, drawn so the feature shows why. */
  idle: boolean;
  /** The goal's release being watched right now; null unless a watch window is open. → docs/spec/needs-you.md#the-lighthouse */
  releaseWatch: ReleaseWatch | null;
}

export interface GoalLine {
  goals: LineGoal[];
  /** Asks no goal on the line carries, in the queue's order. */
  loose: NeedRow[];
  /** Questions waiting on each owner before they pass on, by `feature:<n>` or `module:<name>`. */
  waiting: ReadonlyMap<string, number>;
}

function goalStation(work: GoalWork): number {
  const current = work.stages.find((s) => s.stage.tone !== 'green');
  if (current === undefined) return LINE_WATCH;
  if (current.name === 'Build' && work.prs.length > 0) return REVIEW;
  return STATION_OF[current.name];
}

/** The branch shapes only the fleet cuts; the cockpit's reading of `isHarnessBranch` (`src/pr/prOwnership.ts`). */
const FLEET_BRANCH = /^(issue\/\d+(\/.+)?|job\/.+|lesson\/.+\/.+)$/;

/** A goal whose open pull requests a person wrote, with no agent out on it: the harness only watches. */
function watchedOnly(work: GoalWork): boolean {
  return work.agents.length === 0 && work.prs.length > 0 && work.prs.every((pr) => !FLEET_BRANCH.test(pr.branch));
}

function askPr(ask: NeedRow): number | null {
  if (ask.prNumber != null) return ask.prNumber;
  return 'prNumber' in ask.subject ? ask.subject.prNumber : null;
}

type OriginOf = (agent: Agent) => string | null;

/** The agents out on a train, and what each is doing. */
const crew = (agents: readonly Agent[], originOf: OriginOf): Pick<LineTrain, 'working' | 'jobs'> => ({
  working: agents.map((a) => a.id),
  jobs: agents.map((a) => robotJob(originOf(a))),
});

const PR_ORIGIN = /^(pr:\d+):.+$/;

interface Parts {
  parts: LineTrain[];
  /** The asks and the agents the parts carry. */
  taken: Set<string>;
  busy: Set<string>;
}

function partTrains(work: GoalWork, originOf: OriginOf): Parts {
  const taken = new Set<string>();
  const busy = new Set<string>();
  const live = workParts(work.parts, work.prs);
  if (live.length < 2) return { parts: [], taken, busy };
  const parts = live.map(({ part, pr, mark }): LineTrain => {
    const asks = part.prNumber === null ? [] : work.asks.filter((a) => askPr(a) === part.prNumber);
    for (const ask of asks) taken.add(ask.id);
    const origins = new Set([
      `${work.ref}:part:${part.slug}`,
      ...(part.prNumber === null ? [] : [`pr:${String(part.prNumber)}`]),
    ]);
    const mine = work.agents.filter((a) => origins.has((originOf(a) ?? '').replace(PR_ORIGIN, '$1')));
    for (const { id } of mine) busy.add(id);
    const done = mark === '✓';
    const state: TrainState =
      asks.length > 0 ? 'stopped' : done ? 'done' : mark === '▶' || mine.length > 0 ? 'moving' : 'waiting';
    const at = done ? LINE_JOIN : pr === undefined ? BUILD : REVIEW;
    const prRef = part.prNumber === null ? null : `pr:${String(part.prNumber)}`;
    return {
      key: part.id,
      label: part.slug,
      at,
      state,
      asks,
      ...crew(mine, originOf),
      pr: prRef,
      gates: pr === undefined || done ? null : prGates(pr),
    };
  });
  return { parts, taken, busy };
}

function featureOf(work: GoalWork, titleOf: ReadonlyMap<number, string>): LineGoal['feature'] {
  const parent = work.issue?.parent ?? null;
  if (parent === null) return null;
  return {
    number: parent.number,
    title: parent.title || (titleOf.get(parent.number) ?? `Feature #${String(parent.number)}`),
  };
}

const moduleOfGoal = (
  work: GoalWork,
  feature: LineGoal['feature'],
  moduleOf: ReadonlyMap<number, string>,
  placedIn: ReadonlyMap<number, string>,
): string | null =>
  feature === null ? (placedIn.get(work.issue?.number ?? 0) ?? null) : (moduleOf.get(feature.number) ?? null);

const flagged = (work: GoalWork): boolean => (work.issue?.priority ?? null) !== null;

function lineGoal(
  work: GoalWork,
  snoozedAsks: NeedRow[],
  originOf: OriginOf,
  moduleOf: ReadonlyMap<number, string>,
  titleOf: ReadonlyMap<number, string>,
  placedIn: ReadonlyMap<number, string>,
  releaseWatch: ReleaseWatch | null,
): LineGoal {
  const feature = featureOf(work, titleOf);
  const { parts, taken, busy } = partTrains(work, originOf);
  const asks = work.asks.filter((a) => !taken.has(a.id));
  const moving = work.agents.length > 0 || work.prs.length > 0;
  const snoozed = work.issue?.snoozed ?? null;
  const state: TrainState =
    snoozed !== null
      ? 'snoozed'
      : asks.length > 0
        ? 'stopped'
        : watchedOnly(work)
          ? 'watching'
          : moving
            ? 'moving'
            : 'waiting';
  return {
    key: work.ref,
    ref: work.ref,
    label: work.issue?.title ?? work.ref,
    at: goalStation(work),
    state,
    asks,
    ...crew(
      work.agents.filter((a) => !busy.has(a.id)),
      originOf,
    ),
    pr: null,
    gates: null,
    parts,
    stopped: work.asks.length > 0,
    agents: work.agents.length,
    urgent: work.asks.some(isUrgent),
    priority: flagged(work),
    snoozed: snoozed === null ? null : { until: snoozed.until },
    snoozedAsks,
    held: work.holds.filter((h) => h.tone === 'hold').map((h) => h.text),
    spend: work.issue?.spend?.costUsd ?? null,
    feature,
    module: moduleOfGoal(work, feature, moduleOf, placedIn),
    idle: !inFlight(work) && work.asks.length === 0,
    releaseWatch,
  };
}

/** Modules, then features within them, then goals: at each level the urgent first, a goal in no module after those in one, else as the queue found them. */
function grouped(goals: readonly LineGoal[]): LineGoal[] {
  const first = new Map<string, number>();
  const urgent = new Set<string>();
  const keys = (g: LineGoal): [string, string] => [
    `m:${g.module ?? ''}`,
    `f:${g.module ?? ''}:${String(g.feature?.number ?? 0)}`,
  ];
  goals.forEach((g, i) => {
    for (const k of keys(g)) {
      if (!first.has(k)) first.set(k, i);
      if (g.urgent) urgent.add(k);
    }
  });
  const calm = (k: string): number => Number(!urgent.has(k));
  const order = (k: string): number => first.get(k) ?? 0;
  return goals
    .map((g, i) => ({ g, i }))
    .sort((a, b) => {
      const [am, af] = keys(a.g);
      const [bm, bf] = keys(b.g);
      return (
        calm(am) - calm(bm) ||
        Number(a.g.module === null) - Number(b.g.module === null) ||
        order(am) - order(bm) ||
        calm(af) - calm(bf) ||
        order(af) - order(bf) ||
        Number(b.g.urgent) - Number(a.g.urgent) ||
        Number(a.g.snoozed !== null) - Number(b.g.snoozed !== null) ||
        a.i - b.i
      );
    })
    .map(({ g }) => g);
}

/** A goal is drawn while it is in flight, holds an ask, set aside or not, or is a story waiting under its feature. */
const onTheLine = (work: GoalWork, issue: NonNullable<GoalWork['issue']>, asleep: readonly NeedRow[]): boolean =>
  inFlight(work) || work.asks.length > 0 || asleep.length > 0 || waitingStory(issue);

/** The asks a snooze took out of the queue, by the goal they are on. → docs/spec/snooze.md#its-asks */
function snoozedByGoal(view: CockpitView): Map<string, NeedRow[]> {
  const out = new Map<string, NeedRow[]>();
  for (const row of view.state.asks ?? [])
    if (row.snoozed !== undefined && row.goalRef !== null) out.set(row.goalRef, [...(out.get(row.goalRef) ?? []), row]);
  return out;
}

export function goalLine(view: CockpitView): GoalLine {
  const goals: LineGoal[] = [];
  const onLine = new Set<string>();
  const originOf = (agent: Agent): string | null => standsFor(view.state, view.taskFor(agent)?.originRef ?? null);
  const section = view.state.supervisor;
  const moduleOf = new Map<number, string>();
  const waiting = new Map<string, number>();
  for (const m of section.modules) {
    for (const f of m.features) moduleOf.set(f, m.name);
    if (m.questions.length > 0) waiting.set(`module:${m.name}`, m.questions.length);
  }
  const placedIn = new Map(section.placedGoals.map((p) => [p.goal, p.module] as const));
  const titleOf = new Map<number, string>();
  for (const f of section.features) if (f.title !== null) titleOf.set(f.goal, f.title);
  for (const f of section.features)
    if (f.questions.length > 0) waiting.set(`feature:${String(f.goal)}`, f.questions.length);
  const snoozedAsks = snoozedByGoal(view);
  const watches = releaseWatches(view.state);
  for (const work of goalsOfWork(view)) {
    if (work.ref === NO_GOAL || work.issue === undefined) continue;
    const asleep = snoozedAsks.get(work.ref) ?? [];
    if (!onTheLine(work, work.issue, asleep)) continue;
    goals.push(lineGoal(work, asleep, originOf, moduleOf, titleOf, placedIn, watches.get(work.ref) ?? null));
    for (const ask of work.asks) onLine.add(ask.id);
  }
  return {
    goals: grouped(goals),
    loose: view.needsYou.filter((row) => !onLine.has(row.id)),
    waiting,
  };
}

/**
 * How the goal's lighthouse stands at Watch: `alone` in place of its plain dot, `beside` anything else its
 * train draws there, `ahead` of a train still at an earlier station; null with no release being watched.
 */
export function lightStands(goal: LineGoal): 'alone' | 'beside' | 'ahead' | null {
  if (goal.releaseWatch === null) return null;
  if (goal.at < LINE_WATCH) return 'ahead';
  const plain =
    goal.asks.length === 0 && goal.working.length === 0 && goal.snoozed === null && goal.state !== 'watching';
  return plain ? 'alone' : 'beside';
}

/** Every ask a goal holds, its own train's first. */
export const allAsks = (goal: LineGoal): NeedRow[] => [...goal.asks, ...goal.parts.flatMap((part) => part.asks)];

/** Every agent out on a goal, its own train's first. */
export const allWorking = (goal: LineGoal): string[] => [
  ...goal.working,
  ...goal.parts.flatMap((part) => part.working),
];

const allJobs = (goal: LineGoal): LineTrain['jobs'] => [...goal.jobs, ...goal.parts.flatMap((part) => part.jobs)];

/** The first ask in the queue that names each pull request. */
export function asksByPr(asks: readonly NeedRow[]): ReadonlyMap<number, NeedRow> {
  const byPr = new Map<number, NeedRow>();
  for (const ask of asks) {
    const pr = askPr(ask);
    if (pr !== null && !byPr.has(pr)) byPr.set(pr, ask);
  }
  return byPr;
}

/** Whether a goal's parts are drawn as branches: the operator's own choice, else open where it is stopped. */
export function branchesOpen(goal: LineGoal, pressed: ReadonlyMap<string, boolean>): boolean {
  return goal.parts.length > 0 && (pressed.get(goal.ref) ?? goal.stopped);
}

/** An urgent goal shows only its stopped branches until the operator opens it themselves. */
export function shownParts(goal: LineGoal, pressed: ReadonlyMap<string, boolean>): LineTrain[] {
  if (!goal.urgent || pressed.get(goal.ref) === true) return goal.parts;
  const stopped = goal.parts.filter((part) => part.asks.length > 0);
  return stopped.length === 0 ? goal.parts : stopped;
}

/** A folded goal's own train carries its parts' asks and agents, so a stop or a worker on a branch still shows. */
export function folded(goal: LineGoal): LineGoal {
  const asks = allAsks(goal);
  const working = allWorking(goal);
  return {
    ...goal,
    asks,
    working,
    jobs: allJobs(goal),
    ...(asks.length === goal.asks.length ? {} : { state: 'stopped' as const }),
  };
}

/**
 * A folded module's or feature's row carries every train under it as one, at the first station anything
 * under it is stopped or worked at, its asks in queue order, so folding hides rows and never an ask. A
 * snoozed goal stays out of it, as it is out of the open line's stops.
 */
export function foldedOwner(
  key: string,
  label: string,
  goals: readonly LineGoal[],
  order: ReadonlyMap<string, number>,
): LineTrain | null {
  const trains = goals.filter((g) => g.snoozed === null).map(folded);
  if (trains.length === 0) return null;
  const asks = trains.flatMap((g) => g.asks).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const working = trains.flatMap((g) => g.working);
  const jobs = trains.flatMap((g) => g.jobs);
  const busy = trains.filter((g) => g.asks.length > 0 || g.working.length > 0);
  const at = Math.min(...(busy.length > 0 ? busy : trains).map((g) => g.at));
  const state = asks.length > 0 ? 'stopped' : working.length > 0 ? 'moving' : 'waiting';
  return { key, label, at, state, asks, working, jobs, pr: null, gates: null };
}

/** The parts an open goal keeps hidden, as one train, so an agent out on one still shows; null where none is. */
export function hiddenParts(goal: LineGoal, shown: readonly LineTrain[]): LineTrain | null {
  const hidden = goal.parts.filter((part) => !shown.includes(part));
  if (hidden.length === 0) return null;
  const live = hidden.filter((part) => part.state !== 'done');
  const moving = live.filter((part) => part.state === 'moving');
  return {
    key: `${goal.ref}:more`,
    label: plural(hidden.length, 'more part'),
    at: Math.min(...(moving.length > 0 ? moving : live.length > 0 ? live : hidden).map((part) => part.at)),
    state: moving.length > 0 ? 'moving' : live.length > 0 ? 'waiting' : 'done',
    asks: hidden.flatMap((part) => part.asks),
    working: hidden.flatMap((part) => part.working),
    jobs: hidden.flatMap((part) => part.jobs),
    pr: null,
    gates: null,
  };
}

/** How many of a goal's parts are merged, said in the gap its branches leave; null before its plan is approved. */
export function mergedParts(goal: LineGoal): string | null {
  if (goal.parts.length === 0 || goal.at <= LINE_PLAN) return null;
  const merged = goal.parts.filter((part) => part.at === LINE_JOIN).length;
  return `${String(merged)} of ${String(goal.parts.length)} merged`;
}
