import { z } from 'zod';
import { findingWrite } from '../findings/findingWrite.js';
import { oneLine } from '../../asks/lines.js';
import { issueOriginRef } from '../../issueOrigins.js';
import type { McpTool, ToolCallResult } from '../../mcp/protocol.js';
import { toolSchema } from '../../mcp/schema.js';
import type { FeatureQuestion, Issue } from '../../types.js';
import { checkChoice, labelsText, settleChoice } from '../../insights/labels.js';
import { cardLimitRefusal } from '../cards.js';
import { gapSchema, labelDepsOf } from '../labelling.js';
import type { SupervisorDeps } from '../deps.js';
import { askOperator } from '../tools/askOperator.js';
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
import { hold } from '../tools/hold.js';
import { timerSet } from '../tools/timerSet.js';
import { readTry } from '../tools/readTry.js';
import { questionAsk } from '../tools/questionAsk.js';
import { scriptWrite } from '../tools/scriptWrite.js';
import { readChange, readRegister, readStop } from '../tools/standingReadTools.js';
import { parentFeature } from './featureOf.js';
import { liveModuleOf, moduleContextFor } from '../module/modules.js';
import { askModule, passOnQuestion } from '../module/questions.js';
import { liveGoalsOf, notifyGoals } from './features.js';

// → docs/spec/22-feature-supervisor.md#tools

export const FEATURE_TOOL_NAMES = [
  'feature_read',
  'answer_question',
  'forward_question',
  'notify_goal',
  'suggest_change',
  'ask_operator',
  'timer_set',
  'read_try',
  'question_ask',
  'script_write',
  'read_register',
  'read_change',
  'read_stop',
  'notes_write',
  'finding_write',
  'hold',
] as const;

export type FeatureToolName = (typeof FEATURE_TOOL_NAMES)[number];

const NOTES_MAX = 4000;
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
    'a guess is a forward_question. The goal’s supervisor hears it as feature_answered.',
  inputSchema: toolSchema(answerSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'answer_question', answerSchema, args);
    if (!parsed.ok) return parsed.result;
    const { question: id, answer, reason } = parsed.value;
    const own = ownQuestion(ctx, 'answer_question', id);
    if (!own.ok) return own.result;
    const { question } = own;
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

function forwardSchema(list: string) {
  return z.object({
    question: z.number().int().describe('The id of the open question.'),
    note: z.string().trim().max(NOTE_MAX).optional().describe('What you know that may help the operator answer.'),
    gap: gapSchema(list),
    reason: reasonField,
  });
}

const forwardQuestionTool: SupervisorToolFactory = (ctx) => {
  const labels = labelDepsOf(ctx.deps);
  const schema = forwardSchema(labelsText(labels, 'gap'));
  return {
    description:
      'Pass a goal’s question on when you cannot answer it: to your module’s supervisor where the feature has one, ' +
      'else to the operator as a card on that goal. The answer reaches the goal, and you hear it. Say with `gap` ' +
      `what was missing that the goal had to ask — one of: ${labelsText(labels, 'gap')} — with one line.`,
    inputSchema: toolSchema(schema),
    handler: (args) => {
      const parsed = parseArgs(ctx, 'forward_question', schema, args);
      if (!parsed.ok) return parsed.result;
      const { question: id, note, gap, reason } = parsed.value;
      const own = ownQuestion(ctx, 'forward_question', id);
      if (!own.ok) return own.result;
      const by = `feature #${ctx.caller.goal}`;
      const checked = checkChoice(labels, 'gap', gap, by);
      if (!checked.ok) return refuse(ctx, 'forward_question', `gap: ${checked.error}`);
      const label = settleChoice(labels, checked.value);
      const module = liveModuleOf(ctx.deps, ctx.caller.goal);
      passOnQuestion(ctx.deps, own.question, reason, note, { label, line: checked.value.line, by });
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

const suggestSchema = z.object({
  story: z.number().int().min(1).describe('A story of this feature.'),
  description: z
    .string()
    .trim()
    .min(1)
    .max(CHANGE_MAX)
    .describe('The story’s whole new description, in the tracker’s own format (HTML on Azure DevOps).'),
  source: z
    .string()
    .trim()
    .min(1)
    .max(NOTE_MAX)
    .describe('Where the change comes from: the call, the entry, the goal.'),
  reason: reasonField,
});

const suggestChange: SupervisorToolFactory = (ctx) => ({
  description:
    'Suggest a change to one of the feature’s stories, as a card for the operator. Nothing changes in the tracker ' +
    'unless they accept; then the description is replaced and a comment says why. Name the source.',
  inputSchema: toolSchema(suggestSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'suggest_change', suggestSchema, args);
    if (!parsed.ok) return parsed.result;
    const { story, description, source, reason } = parsed.value;
    const { deps, caller } = ctx;
    const issue = issues(deps).find((i) => i.number === story);
    if (issue === undefined || issue.state !== 'open' || !inFeature(deps, caller.goal, issue))
      return refuse(ctx, 'suggest_change', `#${story} is not an open story of feature #${caller.goal}`);
    if (issue.body.trim() === description.trim())
      return refuse(ctx, 'suggest_change', `#${story}'s description already reads that way`);
    const full = cardLimitRefusal(deps, caller.goal);
    if (full !== null) return refuse(ctx, 'suggest_change', full);
    const escalation = deps.escalations.create({
      type: 'answer_question',
      prompt: [
        `Change the description of #${story} (${issue.title})?`,
        '',
        `Why: ${reason}`,
        `Source: ${source}`,
        '',
        'Proposed description:',
        '',
        description,
      ].join('\n'),
      context: {
        originRef: issueOriginRef('root', story),
        supervisor: { goal: caller.goal, kind: 'story_change' },
        options: ['Accept', 'Decline'],
        change: { story, type: issue.issueType ?? null, before: issue.body, description, source, reason },
      },
    });
    feedRow(ctx, 'asked', `suggested a change to #${story}: ${oneLine(reason)} (source: ${oneLine(source)})`);
    return done({ card: escalation.id, means: 'Nothing changes unless the operator accepts; you hear either way.' });
  },
});

const notesSchema = z.object({
  notes: z
    .string()
    .describe(
      `The feature's current requirements and why, replacing the whole of what was there, at most ${NOTES_MAX} ` +
        'characters. Every goal under the feature is handed these on each wake.',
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
    const { deps, caller } = ctx;
    if (notes.length > NOTES_MAX)
      return refuse(ctx, 'notes_write', `the notes are ${notes.length} characters; the most is ${NOTES_MAX}`);
    if ((deps.store.supervisor.get(caller.goal)?.notes ?? '') === notes)
      return done({ written: false, means: 'The notes already read that way; no goal was woken.' });
    deps.store.supervisor.setNotes(caller.goal, notes);
    const told = notifyGoals(deps, caller.goal, `feature #${caller.goal}'s notes changed: ${oneLine(reason)}`, {});
    const module = liveModuleOf(deps, caller.goal);
    if (module !== null)
      deps.events.enqueue({
        goal: module,
        kind: 'feature_changed',
        summary: `feature #${caller.goal}'s notes changed: ${oneLine(reason)}`,
        payload: { feature: caller.goal, notes },
      });
    feedRow(ctx, 'decided', `notes rewritten: ${reason}`);
    return done({ written: true, length: notes.length, told });
  },
});

const askSchema = z.object({
  prompt: z.string().trim().min(1).describe('The question, answerable in one tap.'),
  options: z.array(z.string().trim().min(1)).max(4).optional().describe('Up to four short answers.'),
  recommend: z.string().optional().describe('The option you would choose.'),
  reason: reasonField,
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
      const parsed = parseArgs(ctx, 'ask_operator', askSchema, args);
      if (!parsed.ok) return parsed.result;
      const { prompt, options, recommend, reason } = parsed.value;
      if (recommend !== undefined && options !== undefined && !options.includes(recommend))
        return refuse(ctx, 'ask_operator', `recommend "${recommend}" is not one of the options`);
      const full = cardLimitRefusal(ctx.deps, ctx.caller.goal);
      if (full !== null) return refuse(ctx, 'ask_operator', full);
      const question = askModule(ctx.deps, module, ctx.caller.goal, {
        prompt,
        options: options ?? null,
        recommend: recommend ?? null,
        reason,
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
  ask_operator: featureAskOperator,
  timer_set: timerSet,
  read_try: readTry,
  question_ask: questionAsk,
  script_write: scriptWrite,
  read_register: readRegister,
  read_change: readChange,
  read_stop: readStop,
  notes_write: featureNotesWrite,
  finding_write: findingWrite,
  hold,
};

export function buildFeatureTools(deps: SupervisorDeps, caller: SupervisorCaller): McpTool[] {
  const ctx = { deps, caller };
  return FEATURE_TOOL_NAMES.map((name) => ({ name, ...FEATURE_TOOLS[name](ctx) }));
}
