import { z } from 'zod';
import { toolSchema } from '../schema.js';
import { answersTarget, lookAtPath, PR_ANSWER_QUESTIONS, PR_ANSWERS } from '../../pr/prAnswers.js';
import { toolError } from '../protocol.js';
import type { PrAnswer, PrAnswerQuestion } from '../../types.js';
import type { ToolFactory } from './context.js';

// → docs/spec/41-answers-on-a-pull-request.md#the-tool

const Answer = z
  .object({
    answer: z
      .string()
      .describe('The answer, in a line or two. "Tiny" with its reason is a complete answer.')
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
  .describe('Either `answer` with `restsOn`, or `unknown` alone.');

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
    'either an answer with what it rests on, or `unknown` with why the diff and the evidence cannot tell. ' +
    'The harness writes them into the pull request’s body, marked as its own, and replaces them on the next ' +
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
    const answers = {} as Record<PrAnswerQuestion, PrAnswer>;
    for (const question of PR_ANSWER_QUESTIONS) {
      const read = readAnswer(input[FIELDS[question]]);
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
function readAnswer(raw: unknown): PrAnswer | string {
  if (typeof raw !== 'object' || raw === null) return 'is missing: every question needs an answer or `unknown`.';
  const { answer, restsOn, unknown } = raw as { answer?: unknown; restsOn?: unknown; unknown?: unknown };
  const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  const tooLong = [answer, restsOn, unknown].some((v) => text(v).length > PR_ANSWERS.maxChars);
  if (tooLong) return `runs past ${PR_ANSWERS.maxChars} characters. An answer is a line or two.`;
  if (text(unknown) !== '') {
    if (text(answer) !== '') return 'has both an answer and `unknown`. Send one.';
    return { kind: 'unknown', why: text(unknown) };
  }
  if (text(answer) === '') return 'has no answer. Send `answer` with `restsOn`, or `unknown` with why.';
  if (text(restsOn) === '') return 'does not say what it rests on. An answer never claims more than its source.';
  return { kind: 'answer', answer: text(answer), restsOn: text(restsOn) };
}
