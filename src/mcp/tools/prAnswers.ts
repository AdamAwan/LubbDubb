import { z } from 'zod';
import { toolSchema } from '../schema.js';
import { answersTarget, lookAtPath, PR_ANSWER_LEVELS, PR_ANSWER_QUESTIONS, PR_ANSWERS } from '../../pr/prAnswers.js';
import { DEFAULT_PR_ANSWERS, type PrAnswerBounds } from '../../pr/prAnswersPolicy.js';
import { toolError } from '../protocol.js';
import type { PrAnswer, PrAnswerLevel, PrAnswerQuestion } from '../../types.js';
import type { ToolFactory } from './context.js';

// → docs/spec/41-answers-on-a-pull-request.md#the-tool

const Answer = z
  .object({
    level: z
      .enum(['clear', 'look', 'stop'])
      .describe(
        'With an answer: `clear` (take it as read), `look` (worth a read) or `stop` (read before merge). The harness draws the light from it.',
      )
      .optional(),
    verdict: z
      .string()
      .describe('With an answer: a few words that carry it on their own, e.g. "Nothing." or "Yes, one difference."')
      .optional(),
    answer: z
      .string()
      .describe('The answer, in a sentence or two. "Tiny" with its reason is a complete answer.')
      .optional(),
    restsOn: z
      .string()
      .describe('What the answer rests on: the file, the plan, the ruling, the signal entry.')
      .optional(),
    unknown: z
      .string()
      .describe(
        'Instead of an answer: why the diff and the evidence cannot tell. Never for a change too small to bother with.',
      )
      .optional(),
  })
  .describe('Either `level`, `verdict`, `answer` and `restsOn`, or `unknown` alone.');

const PrAnswersInput = z.object({
  askedFor: Answer.describe('Is this what we asked for?'),
  undone: Answer.describe('What can’t be undone if this is wrong?'),
  missing: Answer.describe('What’s missing?'),
  reach: Answer.describe('How far does it reach if it’s wrong?'),
  lookAt: z
    .array(z.string())
    .describe(
      'The files or folders, repository-relative, a reviewer should read closely: where this change is most ' +
        `likely to be wrong. At most ${PR_ANSWERS.maxLookAt}. Omit when nothing stands out.`,
    )
    .optional(),
});

const FIELDS: Readonly<Record<PrAnswerQuestion, 'askedFor' | 'undone' | 'missing' | 'reach'>> = {
  'asked-for': 'askedFor',
  undone: 'undone',
  missing: 'missing',
  reach: 'reach',
};

export const prAnswers: ToolFactory = ({ deps, agent, task, ok }) => ({
  description:
    'Report your answers to the four questions about the pull request you were dispatched for. Each is ' +
    'either an answer with its level, verdict and what it rests on, or `unknown` with why the diff and the ' +
    'evidence cannot tell. A field past its length bound is refused, not cut. The harness writes them into the pull request’s body, marked as its own, and replaces them on the next ' +
    'head commit. Name no customer and no person: the body is posted on the provider.',
  inputSchema: toolSchema(PrAnswersInput),
  handler: (args) => {
    const target = answersTarget(task.originRef);
    if (target === null)
      return toolError(
        'pr_answers is for an agent dispatched to answer the four questions on a pull request, and this run ' +
          `was dispatched for ${task.originRef ?? 'no origin'}. Nothing was recorded.`,
      );
    const input = args as Record<string, unknown>;
    const bounds = deps.prAnswerBounds ?? DEFAULT_PR_ANSWERS;
    const answers = {} as Record<PrAnswerQuestion, PrAnswer>;
    for (const question of PR_ANSWER_QUESTIONS) {
      const read = readAnswer(input[FIELDS[question]], bounds);
      if (typeof read === 'string')
        return toolError(`pr_answers rejected: \`${FIELDS[question]}\` ${read} Nothing was recorded.`);
      answers[question] = read;
    }
    const lookAt = readLookAt(input.lookAt);
    if (typeof lookAt === 'string') return toolError(`pr_answers rejected: \`lookAt\` ${lookAt} Nothing was recorded.`);
    deps.store.prReviews.recordAnswers({
      prNumber: target.prNumber,
      headSha: target.headSha,
      answers,
      lookAt,
      agentId: agent.id,
    });
    return ok({
      pullRequest: target.prNumber,
      means:
        'recorded. The harness writes the answers into the pull request’s body on its next pass. Nothing else is needed.',
    });
  },
});

/** The paths to read closely, cleaned and without repeats, or why they are refused. */
function readLookAt(raw: unknown): string[] | string {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.some((p) => typeof p !== 'string')) return 'must be a list of paths.';
  const paths = [...new Set((raw as string[]).map(lookAtPath).filter((p) => p !== ''))];
  if (paths.length > PR_ANSWERS.maxLookAt)
    return `names more than ${PR_ANSWERS.maxLookAt} paths. Name the few that matter.`;
  if (paths.some((p) => p.length > PR_ANSWERS.maxPathChars || /\s/.test(p)))
    return 'holds something that is not a path: one file or folder each, no spaces.';
  return paths;
}

/** The answer, or why it is refused. */
function readAnswer(raw: unknown, bounds: PrAnswerBounds): PrAnswer | string {
  if (typeof raw !== 'object' || raw === null) return 'is missing: every question needs an answer or `unknown`.';
  const { answer, restsOn, unknown, level, verdict } = raw as Record<string, unknown>;
  const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  const past = (name: string, v: unknown, max: number): string | null =>
    text(v).length > max
      ? `\`${name}\` runs past ${max} characters (${text(v).length}). Shorten it; it is not cut.`
      : null;
  const tooLong =
    past('answer', answer, bounds.maxAnswerChars) ??
    past('unknown', unknown, bounds.maxAnswerChars) ??
    past('verdict', verdict, bounds.maxVerdictChars) ??
    past('restsOn', restsOn, bounds.maxRestsOnChars);
  if (tooLong !== null) return tooLong;
  if (text(unknown) !== '') {
    if (text(answer) !== '') return 'has both an answer and `unknown`. Send one.';
    if (level !== undefined)
      return 'has a `level` with `unknown`. An unknown has no level; the harness draws it as unknown.';
    return { kind: 'unknown', why: text(unknown) };
  }
  if (text(answer) === '') return 'has no answer. Send `answer` with `restsOn`, or `unknown` with why.';
  if (text(restsOn) === '') return 'does not say what it rests on. An answer never claims more than its source.';
  if (!PR_ANSWER_LEVELS.includes(level as PrAnswerLevel))
    return `has no \`level\`. Send one of ${PR_ANSWER_LEVELS.map((l) => `\`${l}\``).join(', ')}.`;
  if (text(verdict) === '') return 'has no `verdict`: a few words that carry the answer on their own.';
  return {
    kind: 'answer',
    level: level as PrAnswerLevel,
    verdict: text(verdict),
    answer: text(answer),
    restsOn: text(restsOn),
  };
}
