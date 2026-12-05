import { askedAlready } from '../admission.js';
import type { resolveIssueConclusion } from '../../issueConclusion.js';
import { issueOriginRef } from '../../issueOrigins.js';
import type { RawAction, StageContext } from './context.js';
import { workItemRelease } from './workItemRelease.js';

// → docs/spec/05-dispatcher.md (rule `work-item-back-to-pickup`)

export function workItemBackToPickup(s: StageContext): void {
  if (!s.workItemStates) return;
  const { inReviewState, pickupStates } = s.workItemStates;
  if (pickupStates.includes(inReviewState)) return;
  const returnState = pickupStates[0]!;
  for (const issue of s.ctx.world.issues) {
    if (s.retained.has(issue.number)) continue;
    if (issue.state !== 'open' || issue.workItemState !== inReviewState) continue;
    const verdict = workItemRelease(s, issue);
    if (!verdict) continue;
    const prompt =
      verdict.kind === 'more_work'
        ? `Work item #${issue.number} ("${issue.title}") is in "${inReviewState}" with no open PR, and ` +
          `${outstandingBy(verdict.conclusion)}. The harness never moves a work item backwards, so nothing will ` +
          `pick it up while it sits there. Move it back to "${returnState}" if the fleet should do the rest, or ` +
          `mark the issue done if no more work is expected.`
        : `Work item #${issue.number} ("${issue.title}") is in "${inReviewState}" with no open PR, and its ` +
          `plan was sent back to a planner for a new decomposition. The harness never moves a work item ` +
          `backwards, so nothing will pick it up while it sits there. Move it back to "${returnState}" so the ` +
          `fleet can pick up the amended plan.`;
    const ref = issueOriginRef('reviewStranded', issue.number);
    if (askedAlready(ref, s.ctx.openEscalations, s.ctx.recentDecisions)) continue;
    s.raw.push({
      type: 'escalate_to_human',
      escalationType: 'resolve_ambiguity',
      prompt,
      context: { originRef: ref, issueNumber: issue.number, taskTitle: issue.title },
      rule: 'work-item-back-to-pickup',
      reason:
        `Work item #${issue.number} is open in "${inReviewState}" with no open PR and ` +
        `${verdict.kind === 'more_work' ? 'work reported outstanding' : 'its plan sent back to a planner'}; ` +
        `ask a human whether to move it back rather than moving it.`,
    } satisfies RawAction);
  }
}

function outstandingBy(conclusion: ReturnType<typeof resolveIssueConclusion>): string {
  if (conclusion.by === 'assessor') return 'an assessment of the delivered work found the goal is not reached';
  return `${conclusion.by === 'operator' ? 'you' : 'the agent that worked it'} reported work outstanding`;
}
