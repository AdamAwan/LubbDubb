import type { CockpitView } from './viewModel.js';
import type { NeedRow } from './needsYou.js';
import type { AskKind, SupervisorFeedRow } from '../types.js';
import { LINE_JOIN, LINE_PLAN, LINE_STATIONS, type GoalLine, type LineGoal } from './goalLine.js';
import { goalNumber } from './goalRefs.js';
import { capitalise } from './capitalise.js';
import { plural } from './plural.js';

// → docs/spec/11-needs-you.md#beside-the-ask

/** The feed kinds that carry the supervisor's own reason for what it did. */
const THINKING = new Set(['asked', 'decided', 'action']);

/** The kinds whose yes moves the goal somewhere the line can say, and the words for saying yes. */
const YES: Partial<Record<AskKind, string>> = { merge: 'say merge', plan: 'approve the plan' };

export interface AskContext {
  /** The supervisor's newest reason on the ask's goal, or null where none has written one. */
  thinks: { text: string; at: string; goal: number } | null;
  /** What answering yes moves, or null where the line cannot say. */
  ifYes: { words: string; outcomes: string[] } | null;
  /** Who is waiting on the goal, in a line, or null for nobody. */
  waiting: string | null;
}

function outcomes(row: NeedRow, goal: LineGoal, name: string): string[] {
  if (row.kind === 'plan') {
    return ['The parts are released to the fleet', ...(goal.at === LINE_PLAN ? [`${name} moves to Build`] : [])];
  }
  const part = goal.parts.find((p) => p.asks.some((a) => a.id === row.id));
  if (part === undefined) {
    const next = LINE_STATIONS[Math.max(goal.at + 1, LINE_JOIN)];
    return next === undefined ? [] : [`${name} moves to ${next}`];
  }
  const left = goal.parts.filter((p) => p !== part && p.at < LINE_JOIN).length;
  return [
    `Part ${part.label} merges`,
    left > 0 ? `${name} waits on ${plural(left, 'other part')}` : `${name} moves to Validate`,
  ];
}

function yes(row: NeedRow, goal: LineGoal, name: string): AskContext['ifYes'] {
  const words = YES[row.kind];
  const said = words === undefined ? [] : outcomes(row, goal, name);
  return words === undefined || said.length === 0 ? null : { words, outcomes: said };
}

function waitingOn(view: CockpitView, goal: LineGoal, number: number): string | null {
  const supervisor = view.state.supervisor.supervisors.some((s) => s.goal === number && s.status !== 'retired');
  const who = [goal.agents > 0 ? plural(goal.agents, 'agent') : null, supervisor ? 'the supervisor' : null].filter(
    (w): w is string => w !== null,
  );
  return who.length === 0 ? null : capitalise(`${who.join(' and ')} for #${String(number)}`);
}

const NOTHING: AskContext = { thinks: null, ifYes: null, waiting: null };

/** `feed` is the cockpit's rows, newest first: the feed store's, which streamed rows reach. */
export function askContext(
  view: CockpitView,
  line: GoalLine,
  row: NeedRow,
  feed: readonly SupervisorFeedRow[],
): AskContext {
  const goal = line.goals.find((g) => g.ref === row.goalRef);
  const number = goalNumber(row.goalRef);
  if (goal === undefined || number === null) return NOTHING;
  const said = feed.find((r) => r.goal === number && THINKING.has(r.kind));
  return {
    thinks: said === undefined ? null : { text: said.text, at: said.at, goal: number },
    ifYes: yes(row, goal, `#${String(number)}`),
    waiting: waitingOn(view, goal, number),
  };
}
