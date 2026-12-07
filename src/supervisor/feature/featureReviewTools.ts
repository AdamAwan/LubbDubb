import { z } from 'zod';
import { oneLine } from '../../asks/lines.js';
import { checkGap, gapLabelsText, recordGap, settleChoice, type LabelDeps } from '../../insights/labels.js';
import { toolSchema } from '../../mcp/schema.js';
import { raiseCard } from '../cards.js';
import { gapSchema, labelDepsOf } from '../labelling.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from '../tools/context.js';
import { pendingPlan } from './featureReviews.js';

// → docs/spec/22-feature-supervisor.md#the-plan, docs/spec/22-feature-supervisor.md#the-whole

const NOTE_MAX = 1000;

const reviewSchema = z.object({
  goal: z.number().int().min(1).describe('The goal under this feature whose plan waits on your review.'),
  verdict: z
    .enum(['endorse', 'concerns'])
    .describe('endorse: the plan fits the feature. concerns: the operator must weigh what you say before accepting.'),
  note: z
    .string()
    .trim()
    .min(1)
    .max(NOTE_MAX)
    .describe(
      'Your ruling on each conflict the planner declared, and anything else wrong with the plan. It is put on the ' +
        'approval ask and told to the goal, which works to it.',
    ),
  undeclared: z
    .object({
      label: z
        .enum(['misread', 'convention'])
        .describe('misread: the ticket or the code was misread. convention: the plan breaks a module convention.'),
      line: z.string().trim().min(1).max(NOTE_MAX).describe('The conflict the planner did not declare, in one line.'),
    })
    .optional()
    .describe('A conflict the plan should have declared and did not: a buried doubt. Recorded for Insights.'),
  reason: reasonField,
});

export const reviewPlan: SupervisorToolFactory = (ctx) => ({
  description:
    'Review a plan a goal under this feature proposed, before the operator is asked to approve it. Endorse it, ' +
    'or raise concerns the operator must tick. Your note is your ruling on each declared conflict, and the goal ' +
    'works to it; a standing ruling belongs in your notes too, and a wrong ticket in a suggest_change.',
  inputSchema: toolSchema(reviewSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'review_plan', reviewSchema, args);
    if (!parsed.ok) return parsed.result;
    const { goal, verdict, note, undeclared, reason } = parsed.value;
    const { deps, caller } = ctx;
    const found = pendingPlan(deps, caller.goal, goal, 'review');
    if (!found.ok) return refuse(ctx, 'review_plan', found.why);
    const { plan } = found;
    if (verdict === 'endorse' && undeclared !== undefined)
      return refuse(ctx, 'review_plan', 'a plan with an undeclared conflict is not endorsed; say concerns');
    const status = verdict === 'endorse' ? 'endorsed' : 'concerns';
    const ruling = undeclared === undefined ? note : `${note}\n\nNot declared by the planner: ${undeclared.line}`;
    deps.store.plans.setFeatureReview(plan.id, 'review', { status, feature: caller.goal, note: ruling });
    if (undeclared !== undefined)
      deps.store.labels.use({
        question: 'send_back',
        label: undeclared.label,
        line: undeclared.line,
        goal,
        subject: `plan:${plan.id}`,
        by: `feature #${caller.goal}`,
      });
    deps.events.enqueue({
      goal,
      kind: 'feature_note',
      summary: `feature #${caller.goal} reviewed your plan (${verdict}): ${oneLine(note)}`,
      payload: { feature: caller.goal, note: ruling, plan: plan.id },
      dedupeKey: `plan_reviewed:${plan.id}:${plan.featureReview?.at ?? ''}`,
    });
    deps.triggerCycle();
    feedRow(ctx, 'decided', `reviewed #${goal}'s plan: ${verdict} — ${reason}`);
    return done({ reviewed: goal, verdict, means: 'The approval ask goes to the operator with your note.' });
  },
});

function judgeSchema(labels: LabelDeps) {
  return z.object({
    goal: z.number().int().min(1).describe('The goal under this feature whose every part is done.'),
    aligned: z.boolean().describe('Whether the whole, as built, is what the feature needed.'),
    note: z.string().trim().min(1).max(NOTE_MAX).describe('What the whole does or misses, against the feature.'),
    followUp: z
      .string()
      .trim()
      .min(1)
      .max(NOTE_MAX)
      .optional()
      .describe('Where it is not aligned: the follow-up you would file, for the operator to decide on.'),
    gap: gapSchema(labels).optional(),
    reason: reasonField,
  });
}

export const judgeGoal: SupervisorToolFactory = (ctx) => {
  const labels = labelDepsOf(ctx.deps);
  const schema = judgeSchema(labels);
  return {
    description:
      'Judge a goal under this feature once every part is done: is the whole what the feature needed? Aligned is ' +
      'recorded. Not aligned is a card for the operator with the follow-up you would file, and the gap — what was ' +
      `missing that let it miss — one of: ${gapLabelsText(labels, false)}. Nothing is held back or reopened.`,
    inputSchema: toolSchema(schema),
    handler: (args) => {
      const parsed = parseArgs(ctx, 'judge_goal', schema, args);
      if (!parsed.ok) return parsed.result;
      const { goal, aligned, note, followUp, gap, reason } = parsed.value;
      const { deps, caller } = ctx;
      const found = pendingPlan(deps, caller.goal, goal, 'check');
      if (!found.ok) return refuse(ctx, 'judge_goal', found.why);
      if (aligned) {
        deps.store.plans.setFeatureReview(found.plan.id, 'check', { status: 'aligned', feature: caller.goal, note });
        feedRow(ctx, 'decided', `#${goal} as built is what the feature needed: ${oneLine(note)} — ${reason}`);
        return done({ judged: goal, aligned: true });
      }
      if (followUp === undefined) return refuse(ctx, 'judge_goal', 'a whole that is not aligned needs a followUp');
      const by = `feature #${caller.goal}`;
      const checked = gap === undefined ? null : checkGap(labels, gap, by, false);
      if (checked !== null && !checked.ok) return refuse(ctx, 'judge_goal', `gap: ${checked.error}`);
      const card = raiseCard(ctx, {
        tool: 'judge_goal',
        kind: 'card',
        prompt: [
          `#${goal} is built, but it is not what feature #${caller.goal} needed.`,
          '',
          note,
          '',
          `Follow-up I would file: ${followUp}`,
        ].join('\n'),
        options: ['File the follow-up', 'Leave it as built'],
        recommend: 'File the follow-up',
        reason,
        feedText: `#${goal} as built misses the feature: ${oneLine(note)}`,
      });
      if (!card.ok) return card.result;
      deps.store.plans.setFeatureReview(found.plan.id, 'check', { status: 'misaligned', feature: caller.goal, note });
      const label = checked === null ? null : settleChoice(labels, checked.value.choice);
      recordGap(
        deps.store,
        { escalationId: card.escalation.id, goal, prompt: note },
        checked === null || label === null
          ? null
          : { label, line: checked.value.choice.line, by, source: checked.value.source },
      );
      return done({ judged: goal, aligned: false, card: card.escalation.id });
    },
  };
};
