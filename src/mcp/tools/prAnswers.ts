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
    fix: z
      .string()
      .describe(
        'Optional, with a `look` or `stop` answer: a small change on this branch that would make it `clear` — the missing test or spec update, a feature flag that bounds the reach, a down migration. Omit where none is worth its cost.',
      )
      .optional(),
    unknown: z
      .string()
      .describe(
        'Instead of an answer: why the diff and the evidence cannot tell. Never for a change too small to bother with.',
      )
      .optional(),
  })
  .describe(
    'Either `level`, `verdict`, `answer` and `restsOn`, with `fix` where one is worth making, or `unknown` alone.',
  );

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

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** The answer, or why it is refused. */
function readAnswer(raw: unknown, bounds: PrAnswerBounds): PrAnswer | string {
  if (typeof raw !== 'object' || raw === null) return 'is missing: every question needs an answer or `unknown`.';
  const fields = raw as Record<string, unknown>;
  const tooLong = pastBound(fields, bounds);
  if (tooLong !== null) return tooLong;
  return text(fields.unknown) !== '' ? readUnknown(fields) : readGiven(fields);
}

function pastBound(fields: Record<string, unknown>, bounds: PrAnswerBounds): string | null {
  const limits: [string, number][] = [
    ['answer', bounds.maxAnswerChars],
    ['unknown', bounds.maxAnswerChars],
    ['verdict', bounds.maxVerdictChars],
    ['restsOn', bounds.maxRestsOnChars],
    ['fix', bounds.maxAnswerChars],
  ];
  for (const [name, max] of limits) {
    const length = text(fields[name]).length;
    if (length > max) return `\`${name}\` runs past ${max} characters (${length}). Shorten it; it is not cut.`;
  }
  return null;
}

function readUnknown({ unknown, answer, level, fix }: Record<string, unknown>): PrAnswer | string {
  if (text(answer) !== '') return 'has both an answer and `unknown`. Send one.';
  if (level !== undefined)
    return 'has a `level` with `unknown`. An unknown has no level; the harness draws it as unknown.';
  if (text(fix) !== '') return 'has a `fix` with `unknown`. Name a fix only for an answer you could give.';
  return { kind: 'unknown', why: text(unknown) };
}

function readGiven({ answer, restsOn, level, verdict, fix }: Record<string, unknown>): PrAnswer | string {
  if (text(answer) === '') return 'has no answer. Send `answer` with `restsOn`, or `unknown` with why.';
  if (text(restsOn) === '') return 'does not say what it rests on. An answer never claims more than its source.';
  if (!PR_ANSWER_LEVELS.includes(level as PrAnswerLevel))
    return `has no \`level\`. Send one of ${PR_ANSWER_LEVELS.map((l) => `\`${l}\``).join(', ')}.`;
  if (text(verdict) === '') return 'has no `verdict`: a few words that carry the answer on their own.';
  if (text(fix) !== '' && level === 'clear') return 'has a `fix` on a `clear` answer. There is nothing to fix.';
  return {
    kind: 'answer',
    level: level as PrAnswerLevel,
    verdict: text(verdict),
    answer: text(answer),
    restsOn: text(restsOn),
    ...(text(fix) === '' ? {} : { fix: text(fix) }),
  };
}
