import type { CockpitView } from './viewModel.js';
import { isUrgent, type NeedRow } from './needsYou.js';
import { goalsOfWork, inFlight, workParts, NO_GOAL, type GoalWork, type WorkStage } from './workPage.js';
import { standsFor } from './goalRefs.js';
import type { Agent } from '../types.js';

// → docs/spec/11-needs-you.md#the-line

export const LINE_STATIONS = ['Plan', 'Build', 'Review', 'Validate', 'Close', 'Watch'] as const;

const REVIEW = 2;
/** Where a goal's parts rejoin its own track. */
export const LINE_JOIN = 3;
const LAST = LINE_STATIONS.length - 1;

const STATION_OF: Record<WorkStage['name'], number> = { Plan: 0, Build: 1, Validate: 3, Close: 4, Watch: 5 };

type TrainState = 'stopped' | 'moving' | 'watching' | 'waiting' | 'done';

export interface LineTrain {
  key: string;
  label: string;
  at: number;
  state: TrainState;
  asks: NeedRow[];
  /** The agents out on this train, by id. */
  working: string[];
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
  /** What holds the goal besides its asks, quoted as the place that knows it says it. */
  held: string[];
  /** What the goal has cost so far, in US dollars, or null where nothing is recorded. */
  spend: number | null;
}

export interface GoalLine {
  goals: LineGoal[];
  /** Asks no goal on the line carries, in the queue's order. */
  loose: NeedRow[];
}

function goalStation(work: GoalWork): number {
  const current = work.stages.find((s) => s.stage.tone !== 'green');
  if (current === undefined) return LAST;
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
    const working = work.agents.filter((a) => origins.has(originOf(a) ?? '')).map((a) => a.id);
    for (const id of working) busy.add(id);
    const done = mark === '✓';
    const state: TrainState =
      asks.length > 0 ? 'stopped' : done ? 'done' : mark === '▶' || working.length > 0 ? 'moving' : 'waiting';
    const at = done ? LINE_JOIN : pr === undefined ? 1 : REVIEW;
    return { key: part.id, label: part.slug, at, state, asks, working };
  });
  return { parts, taken, busy };
}

function lineGoal(work: GoalWork, originOf: OriginOf): LineGoal {
  const { parts, taken, busy } = partTrains(work, originOf);
  const asks = work.asks.filter((a) => !taken.has(a.id));
  const moving = work.agents.length > 0 || work.prs.length > 0;
  const state: TrainState =
    asks.length > 0 ? 'stopped' : watchedOnly(work) ? 'watching' : moving ? 'moving' : 'waiting';
  return {
    key: work.ref,
    ref: work.ref,
    label: work.issue?.title ?? work.ref,
    at: goalStation(work),
    state,
    asks,
    working: work.agents.filter((a) => !busy.has(a.id)).map((a) => a.id),
    parts,
    stopped: work.asks.length > 0,
    agents: work.agents.length,
    urgent: work.asks.some(isUrgent),
    held: work.holds.filter((h) => h.tone === 'hold').map((h) => h.text),
    spend: work.issue?.spend?.costUsd ?? null,
  };
}

export function goalLine(view: CockpitView): GoalLine {
  const goals: LineGoal[] = [];
  const onLine = new Set<string>();
  const originOf = (agent: Agent): string | null => standsFor(view.state, view.taskFor(agent)?.originRef ?? null);
  for (const work of goalsOfWork(view)) {
    if (work.ref === NO_GOAL || work.issue === undefined) continue;
    if (!inFlight(work) && work.asks.length === 0) continue;
    goals.push(lineGoal(work, originOf));
    for (const ask of work.asks) onLine.add(ask.id);
  }
  return {
    goals: [...goals.filter((g) => g.urgent), ...goals.filter((g) => !g.urgent)],
    loose: view.needsYou.filter((row) => !onLine.has(row.id)),
  };
}

/** Every ask a goal holds, its own train's first. */
export const allAsks = (goal: LineGoal): NeedRow[] => [...goal.asks, ...goal.parts.flatMap((part) => part.asks)];

/** Every agent out on a goal, its own train's first. */
export const allWorking = (goal: LineGoal): string[] => [
  ...goal.working,
  ...goal.parts.flatMap((part) => part.working),
];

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
