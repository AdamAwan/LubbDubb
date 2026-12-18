import { openPrForIssue } from '../dispatcher/issuePickup.js';
import { prState } from '../pr/prHealth.js';
import type { Store } from '../store/store.js';
import { prGoals } from '../supervisor/sources.js';
import type { GoalLanding, GoalPullRequest, LocalQueueEntry, ProofItem, PullRequest, WorldSnapshot } from '../types.js';

// → docs/spec/local-queue.md#which-branch

/** The goal's pull requests that are open or have merged; a closed, unmerged one is no branch to test. */
export function goalPullRequests(store: Store, goal: number, world: WorldSnapshot | null): GoalPullRequest[] {
  if (world === null) return [];
  const goalOf = prGoals(store, world);
  const issue = world.issues.find((i) => i.number === goal);
  const own = issue === undefined ? null : openPrForIssue(issue, world.pullRequests);
  const seen = new Map<number, GoalPullRequest>();
  const all: PullRequest[] = [...world.pullRequests, ...(world.closedPullRequests ?? [])];
  for (const pr of all) {
    const state = prState(pr);
    if (state === 'closed' || seen.has(pr.number)) continue;
    if (goalOf(pr.number) !== goal && pr.number !== own?.number) continue;
    seen.set(pr.number, { number: pr.number, branch: pr.branch, open: state === 'open' });
  }
  return [...seen.values()];
}

function landedOnIntegration(goal: number, landings: readonly GoalLanding[]): Set<number> {
  return new Set(
    landings.filter((l) => l.onIntegration === true && l.goalRef === `issue:${goal}`).map((l) => l.prNumber),
  );
}

export type QueueRef = { ok: true; ref: string; pr: number | null } | { ok: false; why: string };

/**
 * The open pull request asked for, else the goal's only open one; a refusal rather than a guess between several.
 * `null` when there is no pull request to choose, for the caller's own fallback.
 */
export function openPrChoice(prs: readonly GoalPullRequest[], pr: number | null): QueueRef | null {
  const open = prs.filter((p) => p.open);
  const named = open.map((p) => `#${p.number} (\`${p.branch}\`)`).join(', ');
  if (pr !== null) {
    const chosen = open.find((p) => p.number === pr);
    if (chosen === undefined)
      return {
        ok: false,
        why: `#${pr} is not one of your goal's open pull requests${open.length === 0 ? '' : `; those are ${named}`}`,
      };
    return { ok: true, ref: chosen.branch, pr: chosen.number };
  }
  if (open.length === 1) return { ok: true, ref: open[0]!.branch, pr: open[0]!.number };
  if (open.length > 1)
    return { ok: false, why: `your goal has ${open.length} open pull requests, ${named}: say which with \`pr\`` };
  return null;
}

/**
 * Where a goal's `local` items run: the pull request asked for, else the one their `branch` names, else the goal's
 * only open one, else the integration branch once something of the goal has landed there. Never a guess between
 * several open pull requests, and never the integration branch for work that has not landed.
 */
export function queueRefFor(input: {
  goal: number;
  items: readonly ProofItem[];
  pr: number | null;
  prs: readonly GoalPullRequest[];
  landings: readonly GoalLanding[];
  integrationBranch: string;
}): QueueRef {
  const { prs, integrationBranch } = input;
  const open = prs.filter((p) => p.open);
  const landed = landedOnIntegration(input.goal, input.landings);
  if (input.pr !== null) return openPrChoice(prs, input.pr)!;
  const branches = [...new Set(input.items.flatMap((i) => (i.branch === undefined ? [] : [i.branch])))];
  if (branches.length > 1)
    return {
      ok: false,
      why: `these items test different pull requests (${branches.map((b) => `\`${b}\``).join(', ')}); queue one pull request at a time, with \`pr\``,
    };
  const branch = branches[0];
  if (branch !== undefined) {
    const mine = open.find((p) => p.branch === branch);
    if (mine !== undefined) return { ok: true, ref: mine.branch, pr: mine.number };
    if (prs.some((p) => !p.open && p.branch === branch && landed.has(p.number)))
      return { ok: true, ref: integrationBranch, pr: null };
    return {
      ok: false,
      why: `no pull request of your goal on \`${branch}\` is open or has landed on ${integrationBranch}`,
    };
  }
  const choice = openPrChoice(prs, null);
  if (choice !== null) return choice;
  if (landed.size > 0) return { ok: true, ref: integrationBranch, pr: null };
  return {
    ok: false,
    why: `your goal has no open pull request and nothing of it has landed on ${integrationBranch}, so there is no branch with its work to test`,
  };
}

/**
 * One line for a worker's brief: whether the goal's change is expected in its checkout, and why.
 * → docs/spec/local-queue.md#running-the-head
 */
export function checkoutBasis(input: {
  entry: Pick<LocalQueueEntry, 'goal' | 'ref' | 'askedBy'>;
  prs: readonly GoalPullRequest[];
  landings: readonly GoalLanding[];
  integrationBranch: string;
}): string {
  const { entry, prs, integrationBranch } = input;
  const pr = prs.find((p) => p.open && p.branch === entry.ref);
  if (pr !== undefined)
    return `This is pull request #${pr.number}'s branch, \`${entry.ref}\`: goal #${entry.goal}'s change for that pull request is expected in this checkout.`;
  const landed = [...landedOnIntegration(entry.goal, input.landings)];
  if (entry.ref === integrationBranch && landed.length > 0)
    return (
      `Goal #${entry.goal}'s work has landed on \`${integrationBranch}\` (${landed.map((n) => `#${n}`).join(', ')}), so this ` +
      `checkout of the integration branch contains it and is the right thing to test. Do not refuse it for being the integration branch.`
    );
  return (
    `\`${entry.ref}\` was named by ${entry.askedBy === 'operator' ? 'the operator' : `whoever asked (${entry.askedBy})`}; ` +
    `it is not one of goal #${entry.goal}'s open pull requests${entry.ref === integrationBranch ? ' and none of its work has landed there' : ''}, ` +
    'so whether the change is in it is not known. Test what is there, and say what you found.'
  );
}
