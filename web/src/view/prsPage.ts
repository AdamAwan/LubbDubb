import type { AppState, OpenPullRequest, PrOnYouReason } from '../types.js';
import type { NeedRow } from './needsYou.js';
import { prOnYouReasons } from './needsYouPage.js';
import { assignedToYou } from './prsOnYou.js';
import { goalOfPr } from './goalRefs.js';
import { buildGoalPage, type GoalTrack } from './goalPage.js';
import { buildGoalTrack } from './goalStages.js';

// → docs/spec/pull-requests.md#the-prs-tab

type Stack = AppState['stacks'][number];
type StackRung = Stack['rungs'][number];
type Landing = AppState['stackLandings'][number];

/** The verb sections, in the order the page draws them. */
const PR_SECTIONS = ['call', 'comments', 'describe', 'assign', 'review'] as const satisfies readonly PrOnYouReason[];

export interface PrRow {
  pr: OpenPullRequest;
  reasons: PrOnYouReason[];
  /** The section it is drawn in, which is the word it is answered with; null while it waits on nobody here. */
  verb: PrOnYouReason | null;
  goal: string | null;
  /** The stack it is a rung of, where the stack has two or more open rungs, and that stack's landing. */
  stack: Stack | null;
  landing: Landing | null;
  /** The one line under its title: where it sits in its stack, else the court's first sentence. */
  why: string;
}

interface StackRow {
  rung: StackRung;
  /** The rung's pull request, or null where it is not in the open set the cockpit holds. */
  row: PrRow | null;
}

export interface PrStackBlock {
  stack: Stack;
  goal: string | null;
  landing: Landing | null;
  /** The goal's plan as a track, where it has one. */
  track: GoalTrack | null;
  /** Every open rung, bottom first. */
  rungs: StackRow[];
  /** The rungs that wait on the operator, bottom first: the modal's stops. */
  stops: number[];
}

export type RestRow =
  | { kind: 'pr'; row: PrRow }
  | { kind: 'stack'; stack: Stack; goal: string | null; prs: OpenPullRequest[]; why: string };

export interface PrsPage {
  /** Stacks with asks on two or more of their pull requests, worked as one. */
  stacks: PrStackBlock[];
  sections: { verb: (typeof PR_SECTIONS)[number]; rows: PrRow[] }[];
  /** Every open pull request not waiting on the operator; a stack's are one row. */
  rest: RestRow[];
  /** The pull requests the modal steps through, in the page's order. */
  stops: number[];
  /** Every open pull request's row, by number. */
  rows: ReadonlyMap<number, PrRow>;
}

const byNumber = (a: PrRow, b: PrRow): number => a.pr.number - b.pr.number;

/** A stack's rungs, bottom first. */
const bottomFirst = (stack: Stack): StackRung[] => [...stack.rungs].sort((a, b) => a.position - b.position);

/** A stack's rungs, top first: the order the page and the modal draw them in. */
export const topFirst = (stack: Stack): StackRung[] => bottomFirst(stack).reverse();

const waits = (row: PrRow | null | undefined): boolean => row != null && row.reasons.length > 0;

/** Each pull request's stack, where the stack has two or more open rungs; the first stack wins a fork. */
function stacksByPr(state: AppState): Map<number, Stack> {
  const stackOf = new Map<number, Stack>();
  for (const stack of state.stacks) {
    if (stack.rungs.length < 2) continue;
    for (const rung of stack.rungs) if (!stackOf.has(rung.prNumber)) stackOf.set(rung.prNumber, stack);
  }
  return stackOf;
}

function rowWhy(pr: OpenPullRequest, stack: Stack | null, landing: Landing | null): string {
  const conflict = pr.mergeableState === 'dirty' ? 'merge conflict · ' : '';
  const said = pr.attention.reasons[0] ?? '';
  const rung = stack?.rungs.find((r) => r.prNumber === pr.number);
  if (stack === null || rung === undefined) return `${conflict}${said}`;
  const next = rung.position === 1 ? ' · next to land' : '';
  const held = landing?.blockedBy == null ? '' : ` · held: ${landing.blockedBy}`;
  return `${conflict}${rungLabel(stack, rung)} of a stack of ${String(stack.rungs.length)}${next}${held}`;
}

function stackBlocks(
  state: AppState,
  needs: readonly NeedRow[],
  rows: ReadonlyMap<number, PrRow>,
  stackOf: ReadonlyMap<number, Stack>,
  landingOf: (stack: Stack) => Landing | null,
): PrStackBlock[] {
  const blocks: PrStackBlock[] = [];
  for (const stack of state.stacks) {
    const rungs = bottomFirst(stack).map((rung) => ({ rung, row: rows.get(rung.prNumber) ?? null }));
    const stops = rungs.filter((r) => waits(r.row)).map((r) => r.rung.prNumber);
    if (stops.length < 2 || stackOf.get(rungs[0]?.rung.prNumber ?? -1) !== stack) continue;
    const goal = rungs[0]?.row?.goal ?? null;
    const page = goal === null ? null : buildGoalPage(state, goal, needs, null);
    const track = page === null ? null : buildGoalTrack(page.parts);
    blocks.push({ stack, goal, landing: landingOf(stack), track: track?.total ? track : null, rungs, stops });
  }
  return blocks;
}

function restRows(
  quiet: readonly PrRow[],
  rows: ReadonlyMap<number, PrRow>,
  landingOf: (stack: Stack) => Landing | null,
): RestRow[] {
  const rest: RestRow[] = [];
  const drawn = new Set<string>();
  for (const row of quiet) {
    const { stack } = row;
    if (stack !== null && drawn.has(stack.ref)) continue;
    const members = (stack === null ? [] : bottomFirst(stack))
      .map((r) => rows.get(r.prNumber))
      .filter((r): r is PrRow => r !== undefined && !waits(r));
    const bottom = members[0];
    if (stack === null || bottom === undefined || members.length < 2) {
      rest.push({ kind: 'pr', row });
      continue;
    }
    drawn.add(stack.ref);
    const why = landingOf(stack)?.blockedBy ?? bottom.pr.attention.reasons[0] ?? '';
    rest.push({ kind: 'stack', stack, goal: row.goal, prs: members.map((m) => m.pr), why });
  }
  return rest;
}

export function buildPrsPage(state: AppState, needs: readonly NeedRow[]): PrsPage {
  const stackOf = stacksByPr(state);
  const landings = new Map(state.stackLandings.map((l) => [l.ref, l]));
  const landingOf = (stack: Stack): Landing | null => landings.get(stack.ref) ?? null;
  const rows = new Map(
    state.world.pullRequests.map((pr) => {
      const reasons = prOnYouReasons(pr);
      const stack = stackOf.get(pr.number) ?? null;
      const landing = stack === null ? null : landingOf(stack);
      const verb = reasons.length === 0 ? null : assignedToYou(pr) ? 'review' : (reasons[0] ?? null);
      const why = rowWhy(pr, stack, landing);
      return [pr.number, { pr, reasons, verb, goal: goalOfPr(state, pr.number), stack, landing, why }];
    }),
  );
  const all = [...rows.values()].sort(byNumber);
  const blocks = stackBlocks(state, needs, rows, stackOf, landingOf);
  const inBlock = new Set(blocks.flatMap((b) => b.rungs.map((r) => r.rung.prNumber)));
  const sections = PR_SECTIONS.map((verb) => ({
    verb,
    rows: all.filter((row) => row.verb === verb && !inBlock.has(row.pr.number)),
  })).filter((s) => s.rows.length > 0);
  const quiet = all.filter((row) => !waits(row) && !inBlock.has(row.pr.number));
  return {
    stacks: blocks,
    sections,
    rest: restRows(quiet, rows, landingOf),
    stops: [...blocks.flatMap((b) => b.stops), ...sections.flatMap((s) => s.rows.map((row) => row.pr.number))],
    rows,
  };
}

/** A rung as its plan numbers it (`2/6`), or by its place in the stack where no single plan owns it. */
export function rungLabel(stack: Stack, rung: StackRung): string {
  return rung.partSeq === null || stack.partTotal === null
    ? String(rung.position)
    : `${String(rung.partSeq)}/${String(stack.partTotal)}`;
}

/** How each verb section is named, what it says it holds, and the word its rows are answered with. */
export const PR_SECTION: Record<PrOnYouReason, { title: string; note: string; verb: string; tone: string }> = {
  call: {
    title: 'Your call',
    note: 'the fleet has done its part; a decision of yours is next',
    verb: 'Decide',
    tone: 'amber',
  },
  comments: {
    title: 'Answer comments',
    note: 'a review thread is open and waits on your word',
    verb: 'Reply',
    tone: 'blue',
  },
  describe: {
    title: 'Say what it does',
    note: 'nobody has written its description, and nothing is reviewed until somebody does',
    verb: 'Describe',
    tone: 'grey',
  },
  assign: {
    title: 'Needs a reviewer',
    note: 'the fleet’s work is ready for somebody to look at',
    verb: 'Pick',
    tone: 'violet',
  },
  review: { title: 'Review for someone', note: 'a person asked you to look', verb: 'Review', tone: 'red' },
};
