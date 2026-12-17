import { prState } from '../pr/prHealth.js';
import type { PullRequest, ReviewDecision, ReviewRound } from '../types.js';
import type { Store } from '../store/store.js';
import { prCommentSignalRef } from './reviewThreads.js';

// → docs/spec/review-across-parts.md#the-round

/** Every goal with two or more open pull requests and an unhandled thread on any of them. */
export function reviewRounds(
  prs: readonly PullRequest[],
  goalOf: (pr: number) => number | null,
): Map<number, ReviewRound> {
  const byGoal = new Map<number, PullRequest[]>();
  for (const pr of prs) {
    if (prState(pr) !== 'open') continue;
    const goal = goalOf(pr.number);
    if (goal === null) continue;
    byGoal.set(goal, [...(byGoal.get(goal) ?? []), pr]);
  }
  const rounds = new Map<number, ReviewRound>();
  for (const [goal, mine] of byGoal) {
    if (mine.length < 2) continue;
    const threads = mine.flatMap((pr) =>
      pr.unresolvedComments
        .filter((c) => !c.handled)
        .map((c) => ({ pr: pr.number, ref: prCommentSignalRef(pr.number, c) })),
    );
    if (threads.length === 0) continue;
    rounds.set(goal, { goal, prs: mine.map((pr) => pr.number).sort((a, b) => a - b), threads });
  }
  return rounds;
}

export function roundCovered(round: ReviewRound, decision: ReviewDecision | null): boolean {
  if (decision === null) return false;
  const covers = new Set(decision.covers);
  return round.threads.every((t) => covers.has(t.ref));
}

/** The goal's newest review decisions, or null once a card they name has been answered since. → docs/spec/review-across-parts.md#a-ruling-that-waits-on-a-card */
export function standingReviewDecision(store: Store, goal: number): ReviewDecision | null {
  const decision = store.reviewDecisions.newest(goal);
  if (decision === null) return null;
  const named = decision.decisions.match(/\besc_[A-Za-z0-9_-]+/g) ?? [];
  const settled = named.some((id) => (store.escalations.getEscalation(id)?.answeredAt ?? '') > decision.decidedAt);
  return settled ? null : decision;
}

/** The section a review worker in a round is given, after its prompt and any note. */
export function reviewDecisionsNote(round: ReviewRound, decision: ReviewDecision, prNumber: number): string {
  const others = round.prs.filter((n) => n !== prNumber).map((n) => `#${n}`);
  return (
    `\n\n## The goal's review decisions\n\n` +
    `This pull request is one of ${round.prs.length} open for goal #${round.goal}; the others are ${others.join(', ')}. ` +
    'The goal’s supervisor read the review across all of them before you were dispatched, and decided:\n\n' +
    `${decision.decisions.trim()}\n\n` +
    'Follow these. On a thread one of them settles, make the change it says and reply with it; do not decide that ' +
    'point another way on this pull request, because the other pull requests are being made to match. A thread ' +
    'that arrived after these were written is not yours in this dispatch, whatever the re-check above says: leave ' +
    'it unanswered, and the supervisor takes it in the next round.\n'
  );
}
