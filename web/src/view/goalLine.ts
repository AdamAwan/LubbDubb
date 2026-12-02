import type { CockpitView } from './viewModel.js';
import type { NeedRow } from './needsYou.js';
import { goalsOfWork, inFlight, workParts, NO_GOAL, type GoalWork, type WorkStage } from './workPage.js';

// → docs/spec/11-needs-you.md#the-line

export const LINE_STATIONS = ['Plan', 'Build', 'Review', 'Validate', 'Close', 'Watch'] as const;

const REVIEW = 2;
/** Where a goal's parts rejoin its own track. */
export const LINE_JOIN = 3;
const LAST = LINE_STATIONS.length - 1;

const STATION_OF: Record<WorkStage['name'], number> = { Plan: 0, Build: 1, Validate: 3, Close: 4, Watch: 5 };

type TrainState = 'stopped' | 'moving' | 'waiting' | 'done';

export interface LineTrain {
  key: string;
  label: string;
  at: number;
  state: TrainState;
  asks: NeedRow[];
}

export interface LineGoal extends LineTrain {
  ref: string;
  /** Empty unless the plan has at least two live parts. */
  parts: LineTrain[];
  /** Whether any train of the goal, its own or a part's, is stopped on an ask. */
  stopped: boolean;
  /** How many agents are out on the goal. */
  agents: number;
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

function askPr(ask: NeedRow): number | null {
  if (ask.prNumber != null) return ask.prNumber;
  return 'prNumber' in ask.subject ? ask.subject.prNumber : null;
}

function partTrains(work: GoalWork): { parts: LineTrain[]; taken: Set<string> } {
  const taken = new Set<string>();
  const live = workParts(work.parts, work.prs);
  if (live.length < 2) return { parts: [], taken };
  const parts = live.map(({ part, pr, mark }): LineTrain => {
    const asks = part.prNumber === null ? [] : work.asks.filter((a) => askPr(a) === part.prNumber);
    for (const ask of asks) taken.add(ask.id);
    const done = mark === '✓';
    const state: TrainState = asks.length > 0 ? 'stopped' : done ? 'done' : mark === '▶' ? 'moving' : 'waiting';
    return { key: part.id, label: part.slug, at: done ? LINE_JOIN : pr === undefined ? 1 : REVIEW, state, asks };
  });
  return { parts, taken };
}

function lineGoal(work: GoalWork): LineGoal {
  const { parts, taken } = partTrains(work);
  const asks = work.asks.filter((a) => !taken.has(a.id));
  const busy = work.agents.length > 0 || work.prs.length > 0;
  return {
    key: work.ref,
    ref: work.ref,
    label: work.issue?.title ?? work.ref,
    at: goalStation(work),
    state: asks.length > 0 ? 'stopped' : busy ? 'moving' : 'waiting',
    asks,
    parts,
    stopped: work.asks.length > 0,
    agents: work.agents.length,
  };
}

export function goalLine(view: CockpitView): GoalLine {
  const goals: LineGoal[] = [];
  const onLine = new Set<string>();
  for (const work of goalsOfWork(view)) {
    if (work.ref === NO_GOAL || work.issue === undefined) continue;
    if (!inFlight(work) && work.asks.length === 0) continue;
    goals.push(lineGoal(work));
    for (const ask of work.asks) onLine.add(ask.id);
  }
  return { goals, loose: view.needsYou.filter((row) => !onLine.has(row.id)) };
}

/** Every ask a goal holds, its own train's first. */
export const allAsks = (goal: LineGoal): NeedRow[] => [...goal.asks, ...goal.parts.flatMap((part) => part.asks)];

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
