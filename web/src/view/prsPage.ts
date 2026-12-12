import type { AppState, OpenPullRequest, PrOnYouReason } from '../types.js';
import { prOnYouReasons } from './needsYouPage.js';
import { assignedToYou } from './prsOnYou.js';
import { goalOfPr } from './goalRefs.js';

// → docs/spec/needs-you.md#pull-requests

type Stack = AppState['stacks'][number];
type StackRung = Stack['rungs'][number];

/** The verb sections, in the order the page draws them. */
const PR_SECTIONS = ['call', 'comments', 'describe', 'assign', 'review'] as const satisfies readonly PrOnYouReason[];

export interface PrRow {
  pr: OpenPullRequest;
  reasons: PrOnYouReason[];
  /** The section it is drawn in, which is the word it is answered with. */
  verb: PrOnYouReason;
  goal: string | null;
  /** The stack it is a rung of, where the stack has two or more open rungs. */
  stack: Stack | null;
}

interface StackRow {
  rung: StackRung;
  /** The rung's pull request, or null where it is not in the open set the cockpit holds. */
  row: PrRow | null;
}

export interface PrStackBlock {
  stack: Stack;
  goal: string | null;
  /** Every open rung, bottom first. */
  rungs: StackRow[];
  /** How many of them wait on the operator. */
  onYou: number;
}

export type RestRow =
  | { kind: 'pr'; pr: OpenPullRequest; goal: string | null }
  | { kind: 'stack'; stack: Stack; goal: string | null; prs: OpenPullRequest[] };

export interface PrsPage {
  /** Stacks with asks on two or more of their pull requests, worked as one. */
  stacks: PrStackBlock[];
  sections: { verb: (typeof PR_SECTIONS)[number]; rows: PrRow[] }[];
  /** Every open pull request not waiting on the operator; a stack's are one row. */
  rest: RestRow[];
  /** The pull requests the modal steps through, in the page's order. */
  stops: number[];
  onYou: number;
}

const byNumber = (a: { pr: OpenPullRequest }, b: { pr: OpenPullRequest }): number => a.pr.number - b.pr.number;

/** A stack's rungs, bottom first. */
const bottomFirst = (stack: Stack): StackRung[] => [...stack.rungs].sort((a, b) => a.position - b.position);

const waits = (pr: OpenPullRequest): boolean => prOnYouReasons(pr).length > 0;

/** Each pull request's stack, where the stack has two or more open rungs; the first stack wins a fork. */
function stacksByPr(state: AppState): Map<number, Stack> {
  const stackOf = new Map<number, Stack>();
  for (const stack of state.stacks) {
    if (stack.rungs.length < 2) continue;
    for (const rung of stack.rungs) if (!stackOf.has(rung.prNumber)) stackOf.set(rung.prNumber, stack);
  }
  return stackOf;
}

function stackBlocks(
  state: AppState,
  byPr: ReadonlyMap<number, OpenPullRequest>,
  stackOf: ReadonlyMap<number, Stack>,
  rowOf: (pr: OpenPullRequest) => PrRow,
): PrStackBlock[] {
  const blocks: PrStackBlock[] = [];
  for (const stack of state.stacks) {
    const rungs = bottomFirst(stack).map((rung) => {
      const pr = byPr.get(rung.prNumber);
      return { rung, row: pr === undefined ? null : rowOf(pr) };
    });
    const onYou = rungs.filter((r) => r.row !== null && r.row.reasons.length > 0).length;
    if (onYou < 2 || stackOf.get(rungs[0]?.rung.prNumber ?? -1) !== stack) continue;
    blocks.push({ stack, goal: rungs[0]?.row?.goal ?? null, rungs, onYou });
  }
  return blocks;
}

function restRows(
  state: AppState,
  byPr: ReadonlyMap<number, OpenPullRequest>,
  stackOf: ReadonlyMap<number, Stack>,
  inBlock: ReadonlySet<number>,
): RestRow[] {
  const rest: RestRow[] = [];
  const drawn = new Set<string>();
  const quiet = [...state.world.pullRequests]
    .filter((pr) => !waits(pr) && !inBlock.has(pr.number))
    .sort((a, b) => a.number - b.number);
  for (const pr of quiet) {
    const stack = stackOf.get(pr.number);
    const goal = goalOfPr(state, pr.number);
    const members = (stack === undefined ? [] : bottomFirst(stack))
      .map((r) => byPr.get(r.prNumber))
      .filter((p): p is OpenPullRequest => p !== undefined && !waits(p));
    if (stack === undefined || members.length < 2) rest.push({ kind: 'pr', pr, goal });
    else if (!drawn.has(stack.ref)) {
      drawn.add(stack.ref);
      rest.push({ kind: 'stack', stack, goal, prs: members });
    }
  }
  return rest;
}

export function buildPrsPage(state: AppState): PrsPage {
  const prs = state.world.pullRequests;
  const byPr = new Map(prs.map((pr) => [pr.number, pr]));
  const stackOf = stacksByPr(state);
  const rowOf = (pr: OpenPullRequest): PrRow => {
    const reasons = prOnYouReasons(pr);
    return {
      pr,
      reasons,
      verb: assignedToYou(pr) ? 'review' : (reasons[0] ?? 'call'),
      goal: goalOfPr(state, pr.number),
      stack: stackOf.get(pr.number) ?? null,
    };
  };
  const onYou = prs.filter(waits).map(rowOf);
  const blocks = stackBlocks(state, byPr, stackOf, rowOf);
  const inBlock = new Set(blocks.flatMap((b) => b.rungs.map((r) => r.rung.prNumber)));
  const sections = PR_SECTIONS.map((verb) => ({
    verb,
    rows: onYou.filter((row) => row.verb === verb && !inBlock.has(row.pr.number)).sort(byNumber),
  })).filter((s) => s.rows.length > 0);
  const stops = [
    ...blocks.flatMap((b) =>
      b.rungs.flatMap((r) => (r.row !== null && r.row.reasons.length > 0 ? [r.rung.prNumber] : [])),
    ),
    ...sections.flatMap((s) => s.rows.map((row) => row.pr.number)),
  ];
  return { stacks: blocks, sections, rest: restRows(state, byPr, stackOf, inBlock), stops, onYou: onYou.length };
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
