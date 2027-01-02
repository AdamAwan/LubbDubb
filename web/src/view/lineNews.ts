import type { Agent } from '../types.js';
import { LINE_JOIN, LINE_PLAN, type GoalLine, type LineTrain } from './goalLine.js';
import type { RobotJob } from './robots.js';

// → docs/spec/needs-you.md#what-moved

/** The last agent seen on a train, what it was doing and the station the train stood at. */
interface Stand {
  agent: string;
  job: RobotJob | null;
  at: number;
}

/** What this browser last saw of the line: who was on each train, and which parts of each goal were merged. */
export interface LineLook {
  stands: Record<string, Stand>;
  merged: Record<string, string[]>;
}

/** How a train's robot got where it is since the last look. */
export interface Move {
  agent: string;
  from: number;
  to: number;
  /** What the agent it took over from was doing; null where nobody handed it anything. */
  over: { job: RobotJob | null } | null;
}

export interface LineNews {
  moves: ReadonlyMap<string, Move>;
  /** The parts merged since the last look, by key. */
  carried: ReadonlySet<string>;
}

export const NO_NEWS: LineNews = { moves: new Map(), carried: new Set() };

/** The agents that finished their work, the only ones with something to hand over. */
export const finishedAgents = (agents: readonly Agent[]): ReadonlySet<string> =>
  new Set(agents.filter((a) => a.status === 'done').map((a) => a.id));

function moveOf(now: Stand, last: Stand | undefined, finished: ReadonlySet<string>): Move | null {
  if (last === undefined || now.at < last.at) return null;
  const took = last.agent !== now.agent && finished.has(last.agent);
  if (!took && now.at === last.at) return null;
  return { agent: now.agent, from: last.at, to: now.at, over: took ? { job: last.job } : null };
}

const isMerged = (part: LineTrain): boolean => part.at === LINE_JOIN;

/** What moved on the line since `last`, and the look to keep in its place. With no last look, nothing did. */
export function lineNews(
  line: GoalLine,
  last: LineLook | null,
  finished: ReadonlySet<string>,
): LineNews & { look: LineLook } {
  const look: LineLook = { stands: {}, merged: {} };
  const moves = new Map<string, Move>();
  const carried = new Set<string>();
  for (const goal of line.goals) {
    for (const train of [goal, ...goal.parts]) {
      const before = last?.stands[train.key];
      const agent = train.working[0];
      const now = agent === undefined ? before : { agent, job: train.jobs[0] ?? null, at: train.at };
      if (now === undefined) continue;
      look.stands[train.key] = now;
      const move = agent === undefined ? null : moveOf(now, before, finished);
      if (move !== null) moves.set(train.key, move);
    }
    if (goal.parts.length === 0) continue;
    const known = last?.merged[goal.ref];
    const merged = goal.parts.filter(isMerged).map((part) => part.key);
    look.merged[goal.ref] = merged;
    if (known !== undefined) for (const key of merged) if (!known.includes(key)) carried.add(key);
  }
  return { moves, carried, look };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The stored look, or null where there is none or it cannot be read. */
export function parseLineLook(raw: string | null): LineLook | null {
  if (raw === null) return null;
  try {
    const held = JSON.parse(raw) as unknown;
    if (!isRecord(held) || !isRecord(held['stands']) || !isRecord(held['merged'])) return null;
    const stands = Object.values(held['stands']).every((s) => isRecord(s) && typeof s['at'] === 'number');
    return stands && Object.values(held['merged']).every(Array.isArray) ? (held as unknown as LineLook) : null;
  } catch {
    return null;
  }
}

/** How much of a goal is merged, once its plan is approved; null where it has no parts to merge. */
export function builtOf(goal: LineTrain & { parts: readonly LineTrain[] }): { merged: number; of: number } | null {
  if (goal.parts.length === 0 || goal.at <= LINE_PLAN) return null;
  return { merged: goal.parts.filter(isMerged).length, of: goal.parts.length };
}
