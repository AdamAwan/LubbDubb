import type { CockpitView } from './viewModel.js';
import type { NeedRow } from './needsYou.js';
import type { AskKind } from '../types.js';
import { LINE_JOIN, LINE_STATIONS, type GoalLine, type LineGoal } from './goalLine.js';
import { goalsOfWork } from './workPage.js';
import { goalIssue } from './goalRefs.js';
import { plural } from './plural.js';

// → docs/spec/11-needs-you.md#beside-the-ask

/** The feed kinds that carry the supervisor's own reason for what it did. */
const THINKING = new Set(['asked', 'decided', 'action']);

/** The kinds whose yes moves the goal somewhere the line can say, and the words for saying yes. */
const YES: Partial<Record<AskKind, string>> = { merge: 'say merge', plan: 'approve the plan' };

export interface AskContext {
  /** The supervisor's newest reason on the ask's goal, or null where none has written one. */
  thinks: { text: string; at: string } | null;
  /** What answering yes moves, or null where the line cannot say. */
  ifYes: { words: string; outcomes: string[] } | null;
  /** Who is waiting on the goal, in a line, or null for nobody. */
  waiting: string | null;
}

function outcomes(kind: AskKind, row: NeedRow, goal: LineGoal, name: string): string[] {
  if (kind === 'plan') return ['The parts are released to the fleet', `${name} moves to Build`];
  const part = goal.parts.find((p) => p.asks.some((a) => a.id === row.id));
  if (part === undefined) return [`${name} moves to ${LINE_STATIONS[Math.max(goal.at + 1, LINE_JOIN)] ?? 'Validate'}`];
  const left = goal.parts.filter((p) => p !== part && p.at < LINE_JOIN).length;
  return [
    `Part ${part.label} merges`,
    left > 0 ? `${name} waits on ${plural(left, 'other part')}` : `${name} moves to Validate`,
  ];
}

function waitingOn(view: CockpitView, ref: string, number: number, name: string): string | null {
  const agents = goalsOfWork(view).find((w) => w.ref === ref)?.agents.length ?? 0;
  const supervisor = view.state.supervisor.supervisors.some((s) => s.goal === number && s.status !== 'retired');
  const who = [agents > 0 ? plural(agents, 'agent') : null, supervisor ? 'the supervisor' : null].filter(
    (w): w is string => w !== null,
  );
  if (who.length === 0) return null;
  const said = `${who.join(' and ')} for ${name}`;
  return said.charAt(0).toUpperCase() + said.slice(1);
}

export function askContext(view: CockpitView, line: GoalLine, row: NeedRow): AskContext {
  const goal = row.goalRef === null ? undefined : line.goals.find((g) => g.ref === row.goalRef);
  const number = row.goalRef === null ? undefined : goalIssue(view.state, row.goalRef)?.number;
  if (goal === undefined || number === undefined) return { thinks: null, ifYes: null, waiting: null };
  const name = `#${String(number)}`;
  const said = view.state.supervisor.feed.find((r) => r.goal === number && THINKING.has(r.kind));
  const words = YES[row.kind];
  return {
    thinks: said === undefined ? null : { text: said.text, at: said.at },
    ifYes: words === undefined ? null : { words, outcomes: outcomes(row.kind, row, goal, name) },
    waiting: waitingOn(view, goal.ref, number, name),
  };
}
