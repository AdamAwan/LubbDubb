import { z } from 'zod';
import { oneLine } from '../../asks/lines.js';
import { checkGap, gapLabelsText, recordGap, settleChoice, type LabelDeps } from '../../insights/labels.js';
import { toolSchema } from '../../mcp/schema.js';
import { sourcesFor } from '../../sources/sources.js';
import { raiseCard } from '../cards.js';
import { gapSchema, labelDepsOf } from '../labelling.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from '../tools/context.js';
import { SEND_BACKS_MAX } from '../../plans/featureReview.js';
import { sendPlanBack } from '../../plans/planApproval.js';
import { planIssueNumber } from '../../plans/parts.js';
import type { FeatureSentBack, Plan } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import { basisField, checkBasis } from '../guidance/basis.js';
import { recordGuidance } from '../guidance/guidance.js';
import { pendingPlan, rule } from './featureReviews.js';

// → docs/spec/feature-supervisor.md#the-plan, docs/spec/feature-supervisor.md#the-whole

const NOTE_MAX = 1000;

const SEARCHES_MAX = 10;

const searchSchema = z.object({
  source: z.string().trim().min(1).max(200).describe('The source you searched: a tool, a script, a spec.'),
  query: z.string().trim().min(1).max(400).describe('What you asked it, so the search can be run again.'),
  found: z
    .string()
    .trim()
    .min(1)
    .max(NOTE_MAX)
    .describe('What it held that bears on the plan, with the record named, or "nothing" — never a person’s details.'),
});

const reviewSchema = z.object({
  goal: z.number().int().min(1).describe('The goal under this feature whose plan waits on your review.'),
  verdict: z
    .enum(['endorse', 'send_back', 'concerns'])
    .describe(
      'endorse: the plan takes the feature where it is going. send_back: it is going the wrong way and you know the ' +
        'right one; it is planned again with your note before the operator sees it. concerns: only the operator can ' +
        'settle it, so they must weigh what you say before accepting.',
    ),
  note: z
    .string()
    .trim()
    .min(1)
    .max(NOTE_MAX)
    .describe(
      'Your ruling on each conflict the planner declared, and anything else wrong with the plan. It is put on the ' +
        'approval ask and told to the goal, which works to it. On send_back it is all the next planner is told: say ' +
        'what is wrong with the direction, why, and what to do instead.',
    ),
  basis: basisField.optional().describe('Required with send_back: what the direction you give rests on, quoted.'),
  undeclared: z
    .object({
      label: z
        .enum(['misread', 'convention'])
        .describe('misread: the ticket or the code was misread. convention: the plan breaks a module convention.'),
      line: z.string().trim().min(1).max(NOTE_MAX).describe('The conflict the planner did not declare, in one line.'),
    })
    .optional()
    .describe('A conflict the plan should have declared and did not: a buried doubt. Recorded for Insights.'),
  searched: z
    .array(searchSchema)
    .max(SEARCHES_MAX)
    .default([])
    .describe(
      'Each search of the project’s sources you ran for this plan: for related signals — what customers asked ' +
        'for, live bugs, usage, company goals — and for each open question the planner named. Required where ' +
        'sources are shared; an empty search is still a search, so say "nothing".',
    ),
  unknowns: z
    .string()
    .trim()
    .min(1)
    .max(NOTE_MAX)
    .optional()
    .describe(
      'What the plan depends on that neither it nor any source settles: only a person can answer it. Put on ' +
        'the approval ask for the operator to tick, so it refuses endorse and send_back.',
    ),
  reason: reasonField,
});

const STATUS = { endorse: 'endorsed', send_back: 'sent_back', concerns: 'concerns' } as const;

const TO_OPERATOR = 'The approval ask goes to the operator with your note.';
const MEANS = {
  endorse: TO_OPERATOR,
  send_back: 'A planner writes it again with your note; it comes back to you as plan_proposed.',
  concerns: TO_OPERATOR,
} as const;

function unfitVerdict(
  review: Pick<z.infer<typeof reviewSchema>, 'verdict' | 'undeclared' | 'unknowns' | 'basis'>,
): string | null {
  if (review.verdict === 'send_back' && review.basis === undefined)
    return 'basis is required with send_back: say what the direction you give rests on, quoted';
  if (review.verdict === 'send_back' && review.unknowns !== undefined)
    return 'a planner cannot settle an unknown only a person can; say concerns, or send it back without `unknowns` and raise them on the plan that comes back';
  if (review.verdict !== 'endorse') return null;
  if (review.undeclared !== undefined) return 'a plan with an undeclared conflict is not endorsed; say concerns';
  if (review.unknowns !== undefined)
    return 'a plan with unknowns only a person can settle is not endorsed; say concerns';
  return null;
}

/** Sends the plan back, or says why it may not be. */
function sendBack(deps: Pick<SupervisorDeps, 'store'>, plan: Plan, sent: FeatureSentBack): string | null {
  const goal = planIssueNumber(plan.originRef);
  if (goal === null) return 'the plan is no goal’s';
  if ((plan.featureSentBack?.length ?? 0) >= SEND_BACKS_MAX)
    return `#${goal}'s plan was already sent back ${SEND_BACKS_MAX} times; say concerns, and the operator settles it`;
  const back = sendPlanBack(deps.store, plan.id, goal, sent);
  return back.ok ? null : back.detail;
}

export const reviewPlan: SupervisorToolFactory = (ctx) => ({
  description:
    'Review a plan a goal under this feature proposed, before the operator is asked to approve it. Endorse it, ' +
    `send it back to be planned again (at most ${SEND_BACKS_MAX} times before the operator settles it), or raise ` +
    'concerns the operator must tick. Your note is your ruling on each declared conflict, and the goal ' +
    'works to it; a standing ruling belongs in your notes too, and a wrong ticket in a suggest_change.',
  inputSchema: toolSchema(reviewSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'review_plan', reviewSchema, args);
    if (!parsed.ok) return parsed.result;
    const { goal, verdict, note, basis, undeclared, searched, unknowns, reason } = parsed.value;
    const { deps, caller } = ctx;
    const shared = sourcesFor('feature', deps.config.sources, deps.config.repoRoot) !== null;
    if (shared && searched.length === 0)
      return refuse(ctx, 'review_plan', 'sources are shared: search them for this plan and list it in `searched`');
    const found = pendingPlan(deps, caller.goal, goal, 'review');
    if (!found.ok) return refuse(ctx, 'review_plan', found.why);
    const { plan } = found;
    const unfit = unfitVerdict(parsed.value);
    if (unfit !== null) return refuse(ctx, 'review_plan', unfit);
    const status = STATUS[verdict];
    const ruling = rulingText(note, undeclared?.line, unknowns, searched);
    if (verdict === 'send_back') {
      const rests = checkBasis(deps, basis ?? []);
      if (!rests.ok) return refuse(ctx, 'review_plan', rests.error);
      const why = sendBack(deps, plan, {
        feature: caller.goal,
        note: rulingText(note, undeclared?.line, undefined, []),
        at: deps.now().toISOString(),
      });
      if (why !== null) return refuse(ctx, 'review_plan', why);
      recordGuidance(deps, {
        by: caller.goal,
        goal,
        kind: 'send_back',
        asked: plan.title,
        said: note,
        basis: rests.basis,
      });
    }
    rule(deps, plan.id, 'review', { status, feature: caller.goal, note: ruling });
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
    return done({
      reviewed: goal,
      verdict,
      means: MEANS[verdict],
    });
  },
});

function rulingText(
  note: string,
  undeclared: string | undefined,
  unknowns: string | undefined,
  searched: readonly z.infer<typeof searchSchema>[],
): string {
  const parts = [note];
  if (undeclared !== undefined) parts.push(`Not declared by the planner: ${undeclared}`);
  if (unknowns !== undefined) parts.push(`Unknown, for a person to settle: ${unknowns}`);
  if (searched.length > 0)
    parts.push(
      ['Searched:', ...searched.map((s) => `- ${s.source}, "${oneLine(s.query)}": ${oneLine(s.found)}`)].join('\n'),
    );
  return parts.join('\n\n');
}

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
        rule(deps, found.plan.id, 'check', { status: 'aligned', feature: caller.goal, note });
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
        recommendWhy: 'The goal as built does not give the feature what it needed; the follow-up closes that gap.',
        reason,
        feedText: `#${goal} as built misses the feature: ${oneLine(note)}`,
      });
      if (!card.ok) return card.result;
      rule(deps, found.plan.id, 'check', { status: 'misaligned', feature: caller.goal, note });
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
