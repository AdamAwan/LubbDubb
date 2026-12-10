import { issueOrigin } from '../../plans/planning.js';
import { currentPlanSummary, liveParts } from '../../plans/parts.js';
import { answersBranch, answersFormNote, answersOrigin, isAnswersOriginOf } from '../../pr/prAnswers.js';
import { readOnlyDispatch } from './readOnlyDispatch.js';
import type { RawAction, StageContext } from './context.js';

// → docs/spec/41-answers-on-a-pull-request.md

export function prAnswers(s: StageContext): void {
  const { ctx } = s;
  const skill = s.prAnswersSkill;
  if (skill === null) return;
  for (const owed of s.answersOwed) {
    const pr = ctx.world.pullRequests.find((p) => p.number === owed.prNumber);
    if (pr === undefined || pr.merged || pr.headSha !== owed.headSha) continue;
    if ([...s.activeOrigins].some((o) => isAnswersOriginOf(pr.number, o))) continue;

    const origin = answersOrigin(pr.number, owed.headSha);
    const branch = answersBranch(pr.number);
    const head = owed.headSha.slice(0, 7);
    const title = `Answer the four questions on PR #${pr.number}`;
    const reason = `PR #${pr.number} is described and nothing has answered the four questions for its head ${head}.`;
    s.consider(
      {
        origin,
        rule: 'pr-answers',
        title,
        kind: 'code',
        branch,
        reason,
        action: {
          type: 'dispatch_code_agent',
          ...readOnlyDispatch(branch, pr.branch),
          title,
          prompt:
            s.templates.render('pr-answers', {
              number: pr.number,
              title: pr.title,
              branch: pr.branch,
              base: pr.baseBranch ?? s.defaultBranch,
              head,
              skill,
            }) +
            answersFormNote(s.prAnswerBounds) +
            evidence(s, owed.issueNumber),
          originRef: origin,
          originTitle: pr.title,
          originSummary: `PR #${pr.number} on branch ${pr.branch} · the four questions at ${head}`,
          rule: 'pr-answers',
          reason,
        } satisfies RawAction,
      },
      {
        escalate: (attempts) => ({
          type: 'escalate_to_human',
          escalationType: 'resolve_ambiguity',
          prompt:
            `${attempts} agents were dispatched to answer the four questions on PR #${pr.number} at ${head} and ` +
            'none reported. Nothing further will be dispatched for this commit; a new push starts a fresh round.',
          context: { originRef: origin, taskTitle: title },
          rule: 'pr-answers',
          admission: 'cooldown-escalate',
          reason: `Origin ${origin} hit the ${s.cooldown.maxAttempts}-attempt cap on this commit.`,
        }),
      },
    );
  }
}

/** The plan, the alignment note and the signal entries, each where it exists. */
function evidence(s: StageContext, issueNumber: number | null): string {
  if (issueNumber === null) return '';
  return (
    planNote(s, issueNumber) + s.alignmentNote(issueNumber, 'review') + s.signalsNote(issueNumber, 'answers', s.now)
  );
}

function planNote(s: StageContext, issueNumber: number): string {
  const plan = s.plansByOrigin.get(issueOrigin(issueNumber));
  if (plan === undefined) return '';
  const parts = (s.ctx.planParts ?? []).filter((p) => p.planId === plan.id);
  if (liveParts(parts).length === 0) return '';
  return `\n\n## The plan this was built from\n\n${currentPlanSummary(plan, parts, s.prRefStyle)}`;
}
