import { z } from 'zod';
import { oneLine } from '../../asks/lines.js';
import { checkGap, gapLabelsText, settleChoice, type LabelDeps } from '../../insights/labels.js';
import type { ToolCallResult } from '../../mcp/protocol.js';
import { toolSchema } from '../../mcp/schema.js';
import type { FeatureQuestion } from '../../types.js';
import { askedName } from '../feature/features.js';
import { gapSchema, labelDepsOf } from '../labelling.js';
import { liveModuleOf } from '../module/modules.js';
import { passOnQuestion } from '../module/questions.js';
import {
  done,
  feedRow,
  parseArgs,
  reasonField,
  refuse,
  type SupervisorToolContext,
  type SupervisorToolFactory,
} from '../tools/context.js';
import { answerGiven } from './answerGiven.js';
import { basisField, checkBasis } from './basis.js';

// → docs/spec/guidance.md, docs/spec/feature-supervisor.md#questions

const NOTE_MAX = 1000;

function ownQuestion(
  ctx: SupervisorToolContext,
  tool: 'answer_question' | 'forward_question',
  id: number,
): { ok: true; question: FeatureQuestion } | { ok: false; result: ToolCallResult } {
  const question = ctx.deps.store.features.question(id);
  if (question === null || question.feature !== ctx.caller.goal)
    return { ok: false, result: refuse(ctx, tool, `question ${id} is not one put to you`) };
  if (question.status !== 'open')
    return { ok: false, result: refuse(ctx, tool, `question ${id} is already ${question.status}`) };
  return { ok: true, question };
}

const answerSchema = z.object({
  question: z.number().int().describe('The id of the open question, as the wake message lists it.'),
  answer: z
    .string()
    .trim()
    .min(1)
    .max(NOTE_MAX)
    .describe('Your answer, from what the ticket, the notes, the repository and the sources hold.'),
  basis: basisField,
  reason: reasonField,
});

export const answerQuestion: SupervisorToolFactory = (ctx) => ({
  description:
    'Answer a question yourself, a goal’s or one of its agents’, where what you know settles it. Say with `basis` ' +
    'what the answer rests on, quoted: the operator reads it, and can put it right. Answer only what you know: ' +
    'a guess is a forward_question, and so is a question you can only answer with "wait" because you do not know ' +
    'whose the work is or what should happen to it. A question the goal marked for the operator only cannot be ' +
    'answered here. An agent is typed the answer and carries on; a goal’s supervisor hears it as feature_answered.',
  inputSchema: toolSchema(answerSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'answer_question', answerSchema, args);
    if (!parsed.ok) return parsed.result;
    const { question: id, answer, basis, reason } = parsed.value;
    const own = ownQuestion(ctx, 'answer_question', id);
    if (!own.ok) return own.result;
    const { question } = own;
    if (question.operatorOnly)
      return refuse(
        ctx,
        'answer_question',
        `#${question.goal} said only the operator can settle question ${id}: pass it on with forward_question, ` +
          'with what you know as the note',
      );
    const rests = checkBasis(ctx.deps, basis);
    if (!rests.ok) return refuse(ctx, 'answer_question', rests.error);
    ctx.deps.store.features.settle(id, 'answered', answer, null);
    answerGiven(ctx.deps, { by: ctx.caller.goal, question, goal: question.goal, answer, basis: rests.basis });
    if (question.goal !== question.feature)
      ctx.deps.events.enqueue({
        goal: question.goal,
        kind: 'feature_answered',
        summary: `feature #${question.feature} answered ${question.worker === null ? '' : 'your agent’s question '}"${oneLine(question.prompt)}": ${oneLine(answer)}`,
        payload: { feature: question.feature, question: id, answer, restsOn: rests.basis },
        dedupeKey: `feature_answered:${id}`,
        held: question.worker?.kind === 'ask',
      });
    feedRow(ctx, 'decided', `answered #${question.goal}: ${oneLine(answer)} — ${reason}`);
    return done({ answered: id, goal: question.goal });
  },
});

function forwardSchema(labels: LabelDeps) {
  return z.object({
    question: z.number().int().describe('The id of the open question.'),
    note: z.string().trim().max(NOTE_MAX).optional().describe('What you know that may help the operator answer.'),
    gap: gapSchema(labels),
    reason: reasonField,
  });
}

export const forwardQuestionTool: SupervisorToolFactory = (ctx) => {
  const labels = labelDepsOf(ctx.deps);
  const schema = forwardSchema(labels);
  return {
    description:
      'Pass a question on when you cannot answer it, a goal’s or one of its agents’: to your module’s supervisor where the feature has one, ' +
      'else to the operator as a card on that goal. The answer reaches whoever asked, and you hear it. Say with `gap` ' +
      `what was missing that the goal had to ask — one of: ${gapLabelsText(labels, false)} — with one line, and \`source\` where it should have come from.`,
    inputSchema: toolSchema(schema),
    handler: (args) => {
      const parsed = parseArgs(ctx, 'forward_question', schema, args);
      if (!parsed.ok) return parsed.result;
      const { question: id, note, gap, reason } = parsed.value;
      const own = ownQuestion(ctx, 'forward_question', id);
      if (!own.ok) return own.result;
      const by = askedName(own.question);
      const checked = checkGap(labels, gap, by, false);
      if (!checked.ok) return refuse(ctx, 'forward_question', `gap: ${checked.error}`);
      const { choice, source } = checked.value;
      const label = settleChoice(labels, choice);
      const module = own.question.operatorOnly ? null : liveModuleOf(ctx.deps, ctx.caller.goal);
      passOnQuestion(ctx.deps, own.question, reason, note, { label, line: choice.line, by, source });
      feedRow(
        ctx,
        'asked',
        `passed #${own.question.goal}'s question to ${module === null ? 'the operator' : 'its module'} (gap: ${label}): ${oneLine(own.question.prompt)} — ${reason}`,
      );
      return done({ forwarded: id, to: module === null ? 'operator' : 'module', gap: label });
    },
  };
};
