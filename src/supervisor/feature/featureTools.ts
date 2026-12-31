import { z } from 'zod';
import { findingWrite } from '../findings/findingWrite.js';
import { oneLine } from '../../asks/lines.js';
import { issueOriginRef } from '../../issueOrigins.js';
import type { McpTool, ToolCallResult } from '../../mcp/protocol.js';
import { toolSchema } from '../../mcp/schema.js';
import type { FeatureQuestion, Issue } from '../../types.js';
import { checkGap, gapLabelsText, settleChoice, type LabelDeps } from '../../insights/labels.js';
import { cardLimitRefusal } from '../cards.js';
import { gapSchema, labelDepsOf } from '../labelling.js';
import type { SupervisorDeps } from '../deps.js';
import { askChaseRefusal, askFrameError, askOperator, askOperatorSchema } from '../tools/askOperator.js';
import {
  done,
  feedRow,
  parseArgs,
  reasonField,
  refuse,
  type SupervisorCaller,
  type SupervisorToolContext,
  type SupervisorToolFactory,
} from '../tools/context.js';
import { NOTES_MAX, writeBossNotes } from '../bossNotes.js';
import { caseWrite } from '../tools/caseWrite.js';
import { cardWithdraw } from '../tools/cardWithdraw.js';
import { hold } from '../tools/hold.js';
import { timerSet } from '../tools/timerSet.js';
import { readTry } from '../tools/readTry.js';
import { questionAsk } from '../tools/questionAsk.js';
import { scriptWrite } from '../tools/scriptWrite.js';
import { readChange, readRegister, readStop } from '../tools/standingReadTools.js';
import { parentFeature } from './featureOf.js';
import { liveModuleOf, moduleContextFor } from '../module/modules.js';
import { askModule, passOnQuestion } from '../module/questions.js';
import { liveGoalsOf } from './features.js';
import { briefGoal } from './briefGoal.js';
import { replanGoal } from './replanGoal.js';
import { changedFields, fieldList } from './storyChanges.js';
import { judgeGoal, reviewPlan } from './featureReviewTools.js';

// → docs/spec/feature-supervisor.md#tools

export const FEATURE_TOOL_NAMES = [
  'feature_read',
  'answer_question',
  'forward_question',
  'notify_goal',
  'suggest_change',
  'brief_goal',
  'review_plan',
  'judge_goal',
  'replan_goal',
  'ask_operator',
  'card_withdraw',
  'timer_set',
  'read_try',
  'question_ask',
  'script_write',
  'read_register',
  'read_change',
  'read_stop',
  'notes_write',
  'case_write',
  'finding_write',
  'hold',
] as const;

export type FeatureToolName = (typeof FEATURE_TOOL_NAMES)[number];

const NOTE_MAX = 1000;
const BODY_MAX = 4000;
const CHANGE_MAX = 20_000;

function issues(deps: SupervisorDeps): Issue[] {
  return deps.store.world.getWorldBaseline()?.issues ?? [];
}

/** Whether a story is one of this feature's: placed under it, or a child of it. */
function inFeature(deps: SupervisorDeps, feature: number, story: Issue): boolean {
  return deps.store.features.featureOf(story.number)?.feature === feature || parentFeature(story) === feature;
}

const featureRead: SupervisorToolFactory = (ctx) => ({
  description:
    'Read your feature: its work item, its stories, the goals under it with their supervisors’ notes, and the ' +
    'questions they have put to you.',
  inputSchema: toolSchema(z.object({})),
  handler: () => {
    const { deps, caller } = ctx;
    const all = issues(deps);
    const feature = all.find((i) => i.number === caller.goal) ?? null;
    const stories = all.filter((i) => i.number !== caller.goal && inFeature(deps, caller.goal, i));
    const goals = liveGoalsOf(deps, caller.goal).map((goal) => {
      const row = deps.store.supervisor.get(goal);
      return { goal, title: all.find((i) => i.number === goal)?.title ?? null, status: row?.status, notes: row?.notes };
    });
    feedRow(ctx, 'read', `feature #${caller.goal}: ${stories.length} stories, ${goals.length} goals`);
    return done({
      feature:
        feature === null
          ? null
          : {
              number: feature.number,
              title: feature.title,
              state: feature.state,
              body: feature.body.slice(0, BODY_MAX),
            },
      stories: stories.map((s) => ({
        number: s.number,
        title: s.title,
        state: s.state,
        type: s.issueType ?? null,
        body: s.body,
      })),
      goals,
      questions: deps.store.features.openQuestions(caller.goal),
      module: moduleContextFor(deps, caller.goal),
    });
  },
});

function ownQuestion(
  ctx: SupervisorToolContext,
  tool: FeatureToolName,
  id: number,
): { ok: true; question: FeatureQuestion } | { ok: false; result: ToolCallResult } {
  const question = ctx.deps.store.features.question(id);
  if (question === null || question.feature !== ctx.caller.goal)
    return { ok: false, result: refuse(ctx, tool, `question ${id} is not one put to this feature`) };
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
    .describe('Your answer, from what the feature’s notes and sources hold.'),
  reason: reasonField,
});

const answerQuestion: SupervisorToolFactory = (ctx) => ({
  description:
    'Answer a goal’s question yourself, where what you know of the feature settles it. Answer only what you know: ' +
    'a guess is a forward_question, and so is a question you can only answer with "wait" because you do not know ' +
    'whose the work is or what should happen to it. A question the goal marked for the operator only cannot be ' +
    'answered here. The goal’s supervisor hears it as feature_answered.',
  inputSchema: toolSchema(answerSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'answer_question', answerSchema, args);
    if (!parsed.ok) return parsed.result;
    const { question: id, answer, reason } = parsed.value;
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
    ctx.deps.store.features.settle(id, 'answered', answer, null);
    ctx.deps.events.enqueue({
      goal: question.goal,
      kind: 'feature_answered',
      summary: `feature #${question.feature} answered "${oneLine(question.prompt)}": ${oneLine(answer)}`,
      payload: { feature: question.feature, question: id, answer },
      dedupeKey: `feature_answered:${id}`,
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

const forwardQuestionTool: SupervisorToolFactory = (ctx) => {
  const labels = labelDepsOf(ctx.deps);
  const schema = forwardSchema(labels);
  return {
    description:
      'Pass a goal’s question on when you cannot answer it: to your module’s supervisor where the feature has one, ' +
      'else to the operator as a card on that goal. The answer reaches the goal, and you hear it. Say with `gap` ' +
      `what was missing that the goal had to ask — one of: ${gapLabelsText(labels, false)} — with one line, and \`source\` where it should have come from.`,
    inputSchema: toolSchema(schema),
    handler: (args) => {
      const parsed = parseArgs(ctx, 'forward_question', schema, args);
      if (!parsed.ok) return parsed.result;
      const { question: id, note, gap, reason } = parsed.value;
      const own = ownQuestion(ctx, 'forward_question', id);
      if (!own.ok) return own.result;
      const by = `feature #${ctx.caller.goal}`;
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

const notifySchema = z.object({
  goal: z.number().int().min(1).describe('A goal under this feature.'),
  note: z.string().trim().min(1).max(NOTE_MAX).describe('What that goal’s supervisor should know. It decides.'),
  reason: reasonField,
});

const notifyGoal: SupervisorToolFactory = (ctx) => ({
  description:
    'Tell one goal’s supervisor under this feature something it should weigh — a requirement it is drifting from, ' +
    'a decision that changes its course. It is woken with a feature_note and decides for itself.',
  inputSchema: toolSchema(notifySchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'notify_goal', notifySchema, args);
    if (!parsed.ok) return parsed.result;
    const { goal, note, reason } = parsed.value;
    if (!liveGoalsOf(ctx.deps, ctx.caller.goal).includes(goal))
      return refuse(ctx, 'notify_goal', `#${goal} is not a live goal under feature #${ctx.caller.goal}`);
    ctx.deps.events.enqueue({
      goal,
      kind: 'feature_note',
      summary: oneLine(note),
      payload: { feature: ctx.caller.goal, note },
    });
    feedRow(ctx, 'decided', `told #${goal}: ${oneLine(note)} — ${reason}`);
    return done({ told: goal });
  },
});

const changeText = (what: string) => z.string().trim().min(1).max(CHANGE_MAX).optional().describe(what);

const suggestSchema = z.object({
  story: z.number().int().min(1).describe('A story of this feature, or the feature itself.'),
  title: z.string().trim().min(1).max(NOTE_MAX).optional().describe('Its whole new title.'),
  description: changeText('Its whole new description, in the tracker’s own format (HTML on Azure DevOps).'),
  acceptanceCriteria: changeText(
    'Its whole new acceptance criteria, where the tracker keeps them as their own field (Azure DevOps, in HTML).',
  ),
  source: z
    .string()
    .trim()
    .min(1)
    .max(NOTE_MAX)
    .describe('Where the change comes from: the call, the entry, the goal.'),
  reason: reasonField,
});

type AskedChange = Record<'title' | 'description' | 'acceptanceCriteria', string | null>;

/** Why a suggested change is not put to the operator, or null. */
function suggestRefusal(deps: SupervisorDeps, issue: Issue, asked: AskedChange): string | null {
  const fields = changedFields(asked);
  if (fields.length === 0) return 'name at least one of title, description and acceptanceCriteria';
  const cannot = fields.find((f) => !deps.canSetIssueField(f.field));
  if (cannot?.field === 'acceptanceCriteria')
    return 'this tracker keeps no acceptance criteria field; suggest them as part of the description';
  if (cannot !== undefined) return `this deployment cannot write a ticket's ${fieldList([cannot.field])}`;
  const unchanged =
    asked.acceptanceCriteria === null &&
    (asked.title === null || asked.title === issue.title.trim()) &&
    (asked.description === null || asked.description === issue.body.trim());
  return unchanged ? `#${issue.number} already reads that way` : null;
}

const suggestChange: SupervisorToolFactory = (ctx) => ({
  description:
    'Suggest a change to the feature’s own ticket or one of its stories, as a card for the operator: a new title, ' +
    'description or acceptance criteria. Nothing changes in the tracker unless they accept; then each part named ' +
    'is replaced and a comment says why. Name the source.',
  inputSchema: toolSchema(suggestSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'suggest_change', suggestSchema, args);
    if (!parsed.ok) return parsed.result;
    const { story, source, reason } = parsed.value;
    const { deps, caller } = ctx;
    const issue = issues(deps).find((i) => i.number === story);
    const own = story === caller.goal;
    if (issue === undefined || issue.state !== 'open' || !(own || inFeature(deps, caller.goal, issue)))
      return refuse(ctx, 'suggest_change', `#${story} is neither feature #${caller.goal} nor an open story of it`);
    const asked: AskedChange = {
      title: parsed.value.title ?? null,
      description: parsed.value.description ?? null,
      acceptanceCriteria: parsed.value.acceptanceCriteria ?? null,
    };
    const fields = changedFields(asked);
    const why = suggestRefusal(deps, issue, asked);
    if (why !== null) return refuse(ctx, 'suggest_change', why);
    const full = cardLimitRefusal(deps, caller.goal);
    if (full !== null) return refuse(ctx, 'suggest_change', full);
    const what = fieldList(fields.map((f) => f.field));
    const proposed = fields.flatMap(({ field, value }) => ['', `Proposed ${fieldList([field])}:`, '', value]);
    const escalation = deps.escalations.create({
      type: 'answer_question',
      prompt: [
        own
          ? `Change the ${what} of feature #${story} (${issue.title}), the feature’s own ticket?`
          : `Change the ${what} of #${story} (${issue.title})?`,
        '',
        `Why: ${reason}`,
        `Source: ${source}`,
        ...proposed,
      ].join('\n'),
      context: {
        originRef: issueOriginRef('root', story),
        supervisor: { goal: caller.goal, kind: 'story_change' },
        options: ['Accept', 'Decline'],
        change: {
          story,
          type: issue.issueType ?? null,
          before: issue.body,
          beforeTitle: issue.title,
          ...asked,
          source,
          reason,
        },
      },
    });
    feedRow(ctx, 'asked', `suggested a change to #${story}'s ${what}: ${oneLine(reason)} (source: ${oneLine(source)})`);
    return done({ card: escalation.id, means: 'Nothing changes unless the operator accepts; you hear either way.' });
  },
});

const notesSchema = z.object({
  notes: z
    .string()
    .describe(
      'What the feature’s ticket does not hold — what you watch, changes you suggested and not yet had accepted, ' +
        `the evidence behind them — replacing the whole of what was there, at most ${NOTES_MAX} characters. ` +
        'Every goal under the feature is handed these beside the ticket on each wake.',
    ),
  reason: reasonField,
});

const featureNotesWrite: SupervisorToolFactory = (ctx) => ({
  description:
    `Replace the feature's notes whole, at most ${NOTES_MAX} characters. A change wakes every goal under the ` +
    'feature with a feature_note, so rewrite them only when a requirement or decision changed.',
  inputSchema: toolSchema(notesSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'notes_write', notesSchema, args);
    if (!parsed.ok) return parsed.result;
    const { notes, reason } = parsed.value;
    const write = writeBossNotes(ctx.deps, ctx.caller.goal, notes, reason, 'supervisor');
    if (!write.written && write.why === 'too_long')
      return refuse(ctx, 'notes_write', `the notes are ${notes.length} characters; the most is ${NOTES_MAX}`);
    if (!write.written) return done({ written: false, means: 'The notes already read that way; no goal was woken.' });
    feedRow(ctx, 'decided', `notes rewritten: ${reason}`);
    return done({ written: true, length: notes.length, told: write.told });
  },
});

/** A feature under a live module supervisor asks it first; without one, a card as any supervisor raises. */
const featureAskOperator: SupervisorToolFactory = (ctx) => {
  const card = askOperator(ctx);
  return {
    ...card,
    description:
      'Ask about the feature itself. Where the feature belongs to a module with a supervisor, the question goes ' +
      'to it first and its answer reaches you as module_answered; else it is a card for the operator. You hold at ' +
      'most three open cards and questions together.',
    handler: (args) => {
      const module = liveModuleOf(ctx.deps, ctx.caller.goal);
      if (module === null) return card.handler(args);
      const parsed = parseArgs(ctx, 'ask_operator', askOperatorSchema, args);
      if (!parsed.ok) return parsed.result;
      const frame = askFrameError(parsed.value);
      if (frame !== null) return refuse(ctx, 'ask_operator', frame);
      const chase = askChaseRefusal(ctx, parsed.value);
      if (chase !== null) return chase;
      const { prompt, options, recommend, recommend_why, reason, situation, expected } = parsed.value;
      const full = cardLimitRefusal(ctx.deps, ctx.caller.goal);
      if (full !== null) return refuse(ctx, 'ask_operator', full);
      const question = askModule(ctx.deps, module, ctx.caller.goal, {
        prompt,
        options: options ?? null,
        recommend: recommend ?? null,
        recommendWhy: recommend_why ?? null,
        reason,
        situation,
        expected,
      });
      feedRow(ctx, 'asked', `question to its module: ${oneLine(prompt)} — ${reason}`);
      return done({ question: question.id, means: 'Put to the module’s supervisor first; its answer reaches you.' });
    },
  };
};

const FEATURE_TOOLS: Record<FeatureToolName, SupervisorToolFactory> = {
  feature_read: featureRead,
  answer_question: answerQuestion,
  forward_question: forwardQuestionTool,
  notify_goal: notifyGoal,
  suggest_change: suggestChange,
  brief_goal: briefGoal,
  review_plan: reviewPlan,
  judge_goal: judgeGoal,
  replan_goal: replanGoal,
  ask_operator: featureAskOperator,
  card_withdraw: cardWithdraw,
  timer_set: timerSet,
  read_try: readTry,
  question_ask: questionAsk,
  script_write: scriptWrite,
  read_register: readRegister,
  read_change: readChange,
  read_stop: readStop,
  notes_write: featureNotesWrite,
  case_write: caseWrite,
  finding_write: findingWrite,
  hold,
};

export function buildFeatureTools(deps: SupervisorDeps, caller: SupervisorCaller): McpTool[] {
  const ctx = { deps, caller };
  return FEATURE_TOOL_NAMES.map((name) => ({ name, ...FEATURE_TOOLS[name](ctx) }));
}
