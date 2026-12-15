import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { oneLine } from '../../asks/lines.js';
import { frameLineError } from '../../mcp/humanTasks.js';
import { cardLimitRefusal, chaseRefusal, raiseCard } from '../cards.js';
import { liveFeatureOf } from '../feature/features.js';
import {
  done,
  feedRow,
  parseArgs,
  reasonField,
  refuse,
  type SupervisorToolContext,
  type SupervisorToolFactory,
} from './context.js';
import type { ToolCallResult } from '../../mcp/protocol.js';

// → docs/spec/reaching-the-operator.md#a-card, docs/spec/feature-supervisor.md#questions

export const askOperatorSchema = z.object({
  prompt: z.string().trim().min(1).describe('The question, answerable in one tap.'),
  options: z.array(z.string().trim().min(1)).max(4).optional().describe('Up to four short answers.'),
  recommend: z.string().optional().describe('The option you would choose.'),
  recommend_why: z
    .string()
    .trim()
    .optional()
    .describe(
      'Required with recommend. One line, written for the operator, saying why you would choose it. The card ' +
        'shows it beside the recommended answer.',
    ),
  reason: reasonField.describe(
    'Required. One line, written for the operator, saying why a person has to decide this. The card shows it under the prompt, and the feed shows it for this call.',
  ),
  situation: z
    .string()
    .trim()
    .min(1)
    .max(600)
    .describe(
      'Required. What the issue is, for an operator who has not read your notes: what you were looking at, what you ' +
        'found, and what is at stake. Two or three plain sentences. The card shows it as "The issue".',
    ),
  expected: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine((s) => !s.includes('\n'), 'expected must be one line')
    .describe(
      'Required. One line saying what the operator must do: "Pick one of the options", "Confirm the cut-off date". ' +
        'The card shows it as "From you".',
    ),
  operator_only: z
    .boolean()
    .optional()
    .describe(
      'Set it when only the operator can settle this: whose work something is, what happens to it, a decision no ' +
        'record holds. Your feature passes it on to the operator, adding what it knows, and cannot answer it.',
    ),
  blocking: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('One line on what waits on the answer. The card shows it. Omit it when nothing does.'),
});

type Ask = z.output<typeof askOperatorSchema>;

export function askFrameError(ask: Ask): string | null {
  if (ask.recommend !== undefined && ask.options !== undefined && !ask.options.includes(ask.recommend))
    return `recommend "${ask.recommend}" is not one of the options`;
  if (ask.recommend !== undefined && !ask.recommend_why)
    return 'recommend needs recommend_why: one line telling the operator why you would choose it';
  return (
    frameLineError('reason', ask.reason, true) ??
    frameLineError('blocking', ask.blocking ?? '', false) ??
    frameLineError('recommend_why', ask.recommend_why ?? '', false)
  );
}

/** The refusal of an ask that names one already open on Needs you. → docs/spec/reaching-the-operator.md#no-chasing */
export function askChaseRefusal(ctx: SupervisorToolContext, ask: Ask): ToolCallResult | null {
  const chase = chaseRefusal(ctx.deps, ctx.caller.goal, [ask.prompt, ask.expected, ...(ask.options ?? [])]);
  return chase === null ? null : refuse(ctx, 'ask_operator', chase);
}

/** A goal under a live feature supervisor asks it first; only what it cannot answer reaches the operator. */
function askFeature(ctx: SupervisorToolContext, feature: number, ask: Ask): ToolCallResult {
  const { deps, caller } = ctx;
  const full = cardLimitRefusal(deps, caller.goal);
  if (full !== null) return refuse(ctx, 'ask_operator', full);
  const question = deps.store.features.ask({
    feature,
    goal: caller.goal,
    prompt: ask.prompt,
    options: ask.options ?? null,
    recommend: ask.recommend ?? null,
    recommendWhy: ask.recommend_why ?? null,
    reason: ask.reason,
    situation: ask.situation,
    expected: ask.expected,
    operatorOnly: ask.operator_only === true,
  });
  deps.events.enqueue({
    goal: feature,
    kind: 'goal_question',
    summary: `#${caller.goal} asks: ${oneLine(ask.prompt)}`,
    payload: {
      question: question.id,
      goal: caller.goal,
      ...(ask.options === undefined ? {} : { options: ask.options }),
      ...(ask.recommend === undefined ? {} : { recommend: ask.recommend }),
      ...(ask.recommend_why === undefined ? {} : { recommendWhy: ask.recommend_why }),
      why: ask.reason,
      situation: ask.situation,
      expected: ask.expected,
      ...(ask.operator_only === true ? { operatorOnly: true } : {}),
    },
    dedupeKey: `feature_question:${question.id}`,
  });
  feedRow(ctx, 'asked', `question to feature #${feature}: ${oneLine(ask.prompt)} — ${ask.reason}`);
  return done({
    question: question.id,
    means:
      `Put to the supervisor of feature #${feature} first. Its answer, or the operator's if it passes the ` +
      'question on, reaches you as an event.',
  });
}

export const askOperator: SupervisorToolFactory = (ctx) => ({
  description:
    'Raise one card for the operator on your goal. The answer reaches you as an operator_answered event. ' +
    'Where your goal belongs to a feature with a supervisor, the question goes to that supervisor first and ' +
    'its answer reaches you as feature_answered. A goal holds at most three open cards and questions together.',
  inputSchema: toolSchema(askOperatorSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'ask_operator', askOperatorSchema, args);
    if (!parsed.ok) return parsed.result;
    const frame = askFrameError(parsed.value);
    if (frame !== null) return refuse(ctx, 'ask_operator', frame);
    const chase = askChaseRefusal(ctx, parsed.value);
    if (chase !== null) return chase;
    const { prompt, options, recommend, recommend_why, reason, blocking, situation, expected } = parsed.value;
    const feature = liveFeatureOf(ctx.deps, ctx.caller.goal);
    if (feature !== null && feature !== ctx.caller.goal) return askFeature(ctx, feature, parsed.value);
    const card = raiseCard(ctx, {
      tool: 'ask_operator',
      kind: 'card',
      prompt,
      ...(options === undefined ? {} : { options }),
      ...(recommend === undefined ? {} : { recommend }),
      ...(recommend_why === undefined ? {} : { recommendWhy: recommend_why }),
      reason,
      ...(blocking === undefined ? {} : { blocking }),
      situation,
      expected,
      feedText: `card: ${oneLine(prompt)}`,
    });
    if (!card.ok) return card.result;
    return done({ card: card.escalation.id, means: 'The card is on Needs you; the answer reaches you as an event.' });
  },
});
