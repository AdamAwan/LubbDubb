import type { TownGlance } from '../types.js';
import { plural } from './plural.js';
import type { CockpitView } from './viewModel.js';

// → docs/spec/needs-you.md#celebrations

export interface ClosedGoal {
  ref: string;
  title: string;
  closedAt: string;
}

/** When this browser last had the page in view, and the closed goals it already knew of. */
export interface LastLook {
  at: string;
  known: string[];
}

interface Closures {
  /** The goals to celebrate now, newest first. */
  play: ClosedGoal[];
  /** Whether every one of them closed after the last look. */
  away: boolean;
  /** The look to keep in place of the last. */
  look: LastLook;
}

/** How long before the last look a goal may have closed and still be news: the tracker is swept, and the verdict lands, later. */
const LATE_MS = 24 * 60 * 60 * 1000;

type Closing = Pick<CockpitView['state'], 'retainedRuns'>;

/** The goals the harness worked that the tracker says are closed and nothing says are unfinished. */
export function closedGoals(state: Closing): ClosedGoal[] {
  return state.retainedRuns.flatMap((goal): ClosedGoal[] => {
    const tracker = goal.stale?.tracker;
    if (tracker?.state !== 'closed' || goal.conclusion.verdict === 'more_work') return [];
    if (goal.conclusion.verdict !== 'done' && goal.delivery === null) return [];
    return [{ ref: `issue:${String(goal.number)}`, title: goal.title, closedAt: tracker.changedAt }];
  });
}

/** What closed that this browser has not been told of. With no last look, nothing. */
export function newlyClosed(goals: readonly ClosedGoal[], last: LastLook | null, now: number): Closures {
  const look = { at: new Date(now).toISOString(), known: goals.map((g) => g.ref) };
  if (last === null) return { play: [], away: false, look };
  const lastAt = Date.parse(last.at);
  const play = goals
    .filter((g) => !last.known.includes(g.ref) && Date.parse(g.closedAt) > lastAt - LATE_MS)
    .sort((a, b) => Date.parse(b.closedAt) - Date.parse(a.closedAt));
  return { play, away: play.length > 0 && play.every((g) => Date.parse(g.closedAt) > lastAt), look };
}

/** What the town recorded these goals as earning, in words; null where it recorded nothing for any of them. */
export function earnedBy(goals: readonly ClosedGoal[], town: TownGlance | null): string | null {
  const paid = goals.flatMap(({ ref }) => town?.paid[ref] ?? []);
  const cogs = paid.reduce((sum, goal) => sum + goal.cogs, 0);
  const goes = paid.filter((goal) => goal.freeGo).length;
  const said = [
    ...(cogs === 0 ? [] : [`+${plural(cogs, 'cog')}`]),
    ...(goes === 0 ? [] : [goes === 1 ? 'a free go' : `${String(goes)} free goes`]),
  ];
  return said.length === 0 ? null : said.join(' and ');
}

/** The stored look, or null where there is none or it cannot be read. */
export function parseLook(raw: string | null): LastLook | null {
  if (raw === null) return null;
  try {
    const held = JSON.parse(raw) as Partial<LastLook> | null;
    if (typeof held?.at !== 'string' || Number.isNaN(Date.parse(held.at)) || !Array.isArray(held.known)) return null;
    return { at: held.at, known: held.known };
  } catch {
    return null;
  }
}

/** What the page has seen of its queue while it was in view: since when something waited, and since when nothing has. */
export interface QueueWatch {
  waitingSince: number | null;
  emptySince: number | null;
}

export const UNWATCHED: QueueWatch = { waitingSince: null, emptySince: null };

/** How long asks must have stood in view, and then none, before an empty queue is believed. */
export const SETTLE_MS = 2000;

/** One reading of the queue. `cleared` is true once, when the last ask left in view and none came back. */
export function watchQueue(
  before: QueueWatch,
  { waiting, live, now }: { waiting: number; live: boolean; now: number },
): { watch: QueueWatch; cleared: boolean } {
  if (!live) return { watch: UNWATCHED, cleared: false };
  const { waitingSince, emptySince } = before;
  if (waiting > 0) return { watch: { waitingSince: waitingSince ?? now, emptySince: null }, cleared: false };
  if (waitingSince === null) return { watch: UNWATCHED, cleared: false };
  if (emptySince === null) {
    const stood = now - waitingSince >= SETTLE_MS;
    return { watch: stood ? { waitingSince, emptySince: now } : UNWATCHED, cleared: false };
  }
  return now - emptySince >= SETTLE_MS ? { watch: UNWATCHED, cleared: true } : { watch: before, cleared: false };
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The highest place at or under `note.top` where it covers none of `boxes`; its own place where there is none above `floor`. */
export function clearTop(note: Box, boxes: readonly Box[], floor: number): number {
  const height = note.bottom - note.top;
  const inTheWay = boxes.filter((b) => b.left < note.right && b.right > note.left).sort((a, b) => a.top - b.top);
  let top = note.top;
  for (const box of inTheWay) if (box.top < top + height && box.bottom > top) top = box.bottom + 4;
  return top + height <= floor ? top : note.top;
}
