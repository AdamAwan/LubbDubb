import type { CockpitView } from './viewModel.js';
import { isUrgent, type NeedRow } from './needsYou.js';
import { goalsOfWork, inFlight, waitingStory, workParts, NO_GOAL, type GoalWork, type WorkStage } from './workPage.js';
import { standsFor } from './goalRefs.js';
import { robotJob, type RobotJob } from './robots.js';
import type { Agent } from '../types.js';
import { plural } from './plural.js';
import { prGates, type PrGates } from './prGates.js';
import { releaseWatches, type ReleaseWatch } from './releaseWatch.js';
import { ciOf, ciTogether, ghostOn, runsByGoal, type Ghost, type Run, type TrainCi } from './troubles.js';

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
  /** The CI of the train's own pull requests. */
  ci: TrainCi;
  /** The agent that died on it and nobody has replaced; null on a train with an ask or an agent. → docs/spec/needs-you.md#the-ghost */
  ghost: Ghost | null;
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
  /** Its work is over: it is on the line only until its release's watch ends. */
  resting: boolean;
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

/** What every goal on the line is read against. */
interface Reads {
  originOf: OriginOf;
  moduleOf: ReadonlyMap<number, string>;
  titleOf: ReadonlyMap<number, string>;
  placedIn: ReadonlyMap<number, string>;
  watches: ReadonlyMap<string, ReleaseWatch>;
  runs: ReadonlyMap<string, readonly Run[]>;
  readying: ReadonlySet<string>;
}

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
  /** The agents that were ever out on a part, and the parts' pull requests. */
  runs: Set<Run>;
  prs: Set<number>;
}

type LivePart = ReturnType<typeof workParts>[number];

const isSnoozed = (work: GoalWork): boolean => (work.issue?.snoozed ?? null) !== null;

const partState = (asks: readonly NeedRow[], done: boolean, going: boolean): TrainState =>
  asks.length > 0 ? 'stopped' : done ? 'done' : going ? 'moving' : 'waiting';

/** One part's train: the asks that name its pull request, and the agents out on it. */
function partTrain(
  work: GoalWork,
  { part, pr, mark }: LivePart,
  asks: NeedRow[],
  mine: readonly Agent[],
  ran: readonly Run[],
  { originOf, readying }: Reads,
): LineTrain {
  const done = mark === '✓';
  const open = pr === undefined ? [] : [pr];
  const at = done ? LINE_JOIN : pr === undefined ? BUILD : REVIEW;
  const held = asks.length > 0 || mine.length > 0 || done || isSnoozed(work);
  const ghost = held ? null : ghostOn(ran, { label: part.slug, at, prs: open, readying });
  const going = ghost === null && (mark === '▶' || mine.length > 0);
  return {
    key: part.id,
    label: part.slug,
    at,
    state: partState(asks, done, going),
    asks,
    ...crew(mine, originOf),
    pr: part.prNumber === null ? null : `pr:${String(part.prNumber)}`,
    gates: pr === undefined || done ? null : prGates(pr),
    ci: ciOf(open),
    ghost,
  };
}

function partTrains(work: GoalWork, reads: Reads): Parts {
  const out: Parts = { parts: [], taken: new Set(), busy: new Set(), runs: new Set(), prs: new Set() };
  const live = workParts(work.parts, work.prs);
  if (live.length < 2) return out;
  const runs = reads.runs.get(work.ref) ?? [];
  for (const each of live) {
    const { slug, prNumber } = each.part;
    const asks = prNumber === null ? [] : work.asks.filter((a) => askPr(a) === prNumber);
    const origins = new Set([`${work.ref}:part:${slug}`, ...(prNumber === null ? [] : [`pr:${String(prNumber)}`])]);
    const here = (origin: string | null): boolean => origins.has((origin ?? '').replace(PR_ORIGIN, '$1'));
    const mine = work.agents.filter((a) => here(reads.originOf(a)));
    const ran = runs.filter((run) => here(run.origin));
    for (const ask of asks) out.taken.add(ask.id);
    for (const { id } of mine) out.busy.add(id);
    for (const run of ran) out.runs.add(run);
    if (prNumber !== null) out.prs.add(prNumber);
    out.parts.push(partTrain(work, each, asks, mine, ran, reads));
  }
  return out;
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

/** How a goal's own train stands, before any ghost on it. */
function goalState(work: GoalWork, asks: readonly NeedRow[]): TrainState {
  if (isSnoozed(work)) return 'snoozed';
  if (asks.length > 0) return 'stopped';
  if (watchedOnly(work)) return 'watching';
  return work.agents.length > 0 || work.prs.length > 0 ? 'moving' : 'waiting';
}

/** A goal's own train's place and state, its ghost's where one is on it. */
function goalStands(
  work: GoalWork,
  asks: readonly NeedRow[],
  calm: boolean,
  ran: readonly Run[],
  prs: GoalWork['prs'],
  readying: Reads['readying'],
): Pick<LineTrain, 'at' | 'state' | 'ghost'> {
  const at = goalStation(work);
  const state = goalState(work, asks);
  if (!calm || (state !== 'moving' && state !== 'waiting')) return { at, state, ghost: null };
  const ghost = ghostOn(ran, { label: work.issue?.title ?? work.ref, at, prs, readying });
  if (ghost === null) return { at, state, ghost };
  return { at: ghost.job === 'build' ? BUILD : at, state: 'waiting', ghost };
}

function lineGoal(work: GoalWork, snoozedAsks: NeedRow[], reads: Reads): LineGoal {
  const { originOf, moduleOf, titleOf, placedIn } = reads;
  const feature = featureOf(work, titleOf);
  const { parts, taken, busy, runs, prs } = partTrains(work, reads);
  const asks = work.asks.filter((a) => !taken.has(a.id));
  const mine = work.agents.filter((a) => !busy.has(a.id));
  const own = work.prs.filter((pr) => !prs.has(pr.number));
  const ran = (reads.runs.get(work.ref) ?? []).filter((run) => !runs.has(run));
  const snoozed = work.issue?.snoozed ?? null;
  const resting = !hasWork(work, snoozedAsks);
  return {
    key: work.ref,
    ref: work.ref,
    label: work.issue?.title ?? work.ref,
    ...goalStands(work, asks, mine.length === 0, ran, own, reads.readying),
    asks,
    ...crew(mine, originOf),
    pr: null,
    gates: null,
    ci: ciOf(own),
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
    idle: !resting && !inFlight(work) && work.asks.length === 0,
    resting,
    releaseWatch: reads.watches.get(work.ref) ?? null,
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

/** In flight, holding an ask, set aside or not, or a story waiting under its feature. */
const hasWork = (work: GoalWork, asleep: readonly NeedRow[]): boolean =>
  inFlight(work) || work.asks.length > 0 || asleep.length > 0 || waitingStory(work.issue);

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
  const reads: Reads = {
    originOf,
    moduleOf,
    titleOf,
    placedIn,
    watches: releaseWatches(view.state, view.now),
    runs: runsByGoal(view, originOf),
    readying: new Set(view.state.readying.flatMap((r) => (r.originRef === null ? [] : [r.originRef]))),
  };
  for (const work of goalsOfWork(view, reads.watches.keys())) {
    if (work.ref === NO_GOAL || work.issue === undefined) continue;
    const asleep = snoozedAsks.get(work.ref) ?? [];
    if (!hasWork(work, asleep) && !reads.watches.has(work.ref)) continue;
    goals.push(lineGoal(work, asleep, reads));
    for (const ask of work.asks) onLine.add(ask.id);
  }
  return {
    goals: grouped([...goals.filter((g) => !g.resting), ...goals.filter((g) => g.resting)]),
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

/** The first ghost of several trains drawn as one, which an ask or an agent on any of them stands in front of. */
const ghostOf = (trains: readonly LineTrain[], asks: readonly NeedRow[], working: readonly string[]): Ghost | null =>
  asks.length > 0 || working.length > 0 ? null : (trains.find((t) => t.ghost !== null)?.ghost ?? null);

/** A folded goal's own train carries its parts' asks and agents, so a stop or a worker on a branch still shows. */
export function folded(goal: LineGoal): LineGoal {
  const asks = allAsks(goal);
  const working = allWorking(goal);
  const ghost = ghostOf([goal, ...goal.parts], asks, working);
  const moves = goal.state === 'waiting' && working.length > 0;
  return {
    ...goal,
    asks,
    working,
    jobs: allJobs(goal),
    ci: ciTogether([goal, ...goal.parts]),
    ghost,
    ...(asks.length > goal.asks.length ? { state: 'stopped' as const } : moves ? { state: 'moving' as const } : {}),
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
  const busy = trains.filter((g) => g.asks.length > 0 || g.working.length > 0 || g.ghost !== null);
  const at = Math.min(...(busy.length > 0 ? busy : trains).map((g) => g.at));
  const state = asks.length > 0 ? 'stopped' : working.length > 0 ? 'moving' : 'waiting';
  const ghost = ghostOf(trains, asks, working);
  return { key, label, at, state, asks, working, jobs, pr: null, gates: null, ci: ciTogether(trains), ghost };
}

/** The parts an open goal keeps hidden, as one train, so an agent out on one still shows; null where none is. */
export function hiddenParts(goal: LineGoal, shown: readonly LineTrain[]): LineTrain | null {
  const hidden = goal.parts.filter((part) => !shown.includes(part));
  if (hidden.length === 0) return null;
  const live = hidden.filter((part) => part.state !== 'done');
  const moving = live.filter((part) => part.state === 'moving');
  const asks = hidden.flatMap((part) => part.asks);
  const working = hidden.flatMap((part) => part.working);
  return {
    key: `${goal.ref}:more`,
    label: plural(hidden.length, 'more part'),
    at: Math.min(...(moving.length > 0 ? moving : live.length > 0 ? live : hidden).map((part) => part.at)),
    state: moving.length > 0 ? 'moving' : live.length > 0 ? 'waiting' : 'done',
    asks,
    working,
    jobs: hidden.flatMap((part) => part.jobs),
    pr: null,
    gates: null,
    ci: ciTogether(hidden),
    ghost: ghostOf(hidden, asks, working),
  };
}

/** How many of a goal's parts are merged, said in the gap its branches leave; null before its plan is approved. */
export function mergedParts(goal: LineGoal): string | null {
  if (goal.parts.length === 0 || goal.at <= LINE_PLAN) return null;
  const merged = goal.parts.filter((part) => part.at === LINE_JOIN).length;
  return `${String(merged)} of ${String(goal.parts.length)} merged`;
}
