import type { PullRequest } from '../../../types.js';
import { answerGapsNote, answersFixOrigin } from '../../../pr/prAnswers.js';
import type { StageContext } from '../context.js';
import type { PrConcern } from './concern.js';

// → docs/spec/41-answers-on-a-pull-request.md#striving-for-green

export function answersFixConcern(pr: PullRequest, s: StageContext): PrConcern | null {
  if (s.prAnswersSkill === null) return null;
  const found = s.answerGaps.get(pr.number);
  if (found === undefined || found.headSha !== pr.headSha) return null;
  const head = found.headSha.slice(0, 7);
  const count = found.gaps.length;
  return {
    rule: 'pr-answers-fix',
    origin: answersFixOrigin(pr.number),
    title: `Close ${count === 1 ? 'a gap' : `${count} gaps`} the four questions found on PR #${pr.number}`,
    prompt:
      s.templates.render('pr-answers-fix', { number: pr.number, title: pr.title, branch: pr.branch }) +
      answerGapsNote(found.gaps) +
      s.instrumentationNote,
    dispatchReason: `The answers on PR #${pr.number} at ${head} name ${count} fix${count === 1 ? '' : 'es'} that would turn them green.`,
    note: `The four questions on PR #${pr.number} name fixes: ${found.gaps.map((g) => g.fix).join(' · ')}`,
    originTitle: pr.title,
    originSummary: `PR #${pr.number} on branch ${pr.branch} · ${count} answer fix${count === 1 ? '' : 'es'} at ${head}`,
  };
}
