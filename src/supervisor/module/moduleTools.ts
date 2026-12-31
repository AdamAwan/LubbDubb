import { z } from 'zod';
import { explainStepIn } from '../stepIns/explainStepIn.js';
import { findingWrite } from '../findings/findingWrite.js';
import { oneLine } from '../../asks/lines.js';
import type { McpTool, ToolCallResult } from '../../mcp/protocol.js';
import { toolSchema } from '../../mcp/schema.js';
import type { ModuleQuestion, WorkerAsk } from '../../types.js';
import { checkGap, gapLabelsText, settleChoice, type LabelDeps } from '../../insights/labels.js';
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
import { NOTES_MAX, writeBossNotes } from '../bossNotes.js';
import { caseWrite } from '../tools/caseWrite.js';
import { cardWithdraw } from '../tools/cardWithdraw.js';
import { hold } from '../tools/hold.js';
import { timerSet } from '../tools/timerSet.js';
import { readTry } from '../tools/readTry.js';
import { questionAsk } from '../tools/questionAsk.js';
import { scriptWrite } from '../tools/scriptWrite.js';
import { readChange, readRegister, readStop } from '../tools/standingReadTools.js';
import { liveFeatureOf } from '../feature/features.js';
import { liveFeaturesOf, liveModuleOf, moduleFor, readModuleDoc } from './modules.js';
import { answerGiven } from '../guidance/answerGiven.js';
import { basisField, checkBasis } from '../guidance/basis.js';
import { recordGuidance } from '../guidance/guidance.js';
import { forwardModuleQuestion, workerRoot } from './questions.js';

// → docs/spec/module-supervisor.md#tools

export const MODULE_TOOL_NAMES = [
  'module_read',
  'answer_question',
  'forward_question',
  'notify_feature',
  'notify_goal',
  'suggest_doc_change',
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
  'explain_step_in',
  'hold',
] as const;

export type ModuleToolName = (typeof MODULE_TOOL_NAMES)[number];

const NOTE_MAX = 1000;
const READ_DOC_MAX = 40_000;
const DOC_CHANGE_MAX = 40_000;

function name(ctx: SupervisorToolContext): string {
  return moduleFor(ctx.deps, ctx.caller.goal)?.name ?? `module ${-ctx.caller.goal}`;
}

const moduleRead: SupervisorToolFactory = (ctx) => ({
  description:
    'Read your module: its document as the repository holds it now, its features with their supervisors’ notes ' +
    'and goals, and the questions put to you.',
  inputSchema: toolSchema(z.object({})),
  handler: () => {
    const { deps, caller } = ctx;
    const module = moduleFor(deps, caller.goal);
    const issues = deps.store.world.getWorldBaseline()?.issues ?? [];
    const features = liveFeaturesOf(deps, caller.goal).map((feature) => ({
      feature,
      title: issues.find((i) => i.number === feature)?.title ?? null,
      notes: deps.store.supervisor.get(feature)?.notes ?? '',
      goals: deps.store.features.goalsOf(feature),
    }));
    feedRow(ctx, 'read', `module ${name(ctx)}: ${features.length} features`);
    return done({
      module: module === null ? null : { name: module.name, doc: module.doc },
      document: module === null ? null : readModuleDoc(deps.config.repoRoot, module.doc, READ_DOC_MAX),
      features,
      questions: deps.store.modules.openQuestions(-caller.goal),
    });
  },
});

function ownQuestion(
  ctx: SupervisorToolContext,
  tool: ModuleToolName,
  id: number,
): { ok: true; question: ModuleQuestion } | { ok: false; result: ToolCallResult } {
  const question = ctx.deps.store.modules.question(id);
  if (question === null || question.module !== -ctx.caller.goal)
    return { ok: false, result: refuse(ctx, tool, `question ${id} is not one put to this module`) };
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
    .describe('Your answer, from what the module’s document, notes and sources hold.'),
  basis: basisField,
  reason: reasonField,
});

function answered(
  deps: SupervisorDeps,
  question: ModuleQuestion,
  module: string,
  answer: string,
  waits: WorkerAsk['kind'] | null,
): void {
  const asked = oneLine(question.prompt);
  if (question.goal !== null)
    deps.events.enqueue({
      goal: question.goal,
      kind: 'feature_answered',
      summary: `module ${module} answered ${waits === null ? '' : 'your agent’s question '}"${asked}": ${oneLine(answer)}`,
      payload: { feature: question.feature, module: -question.module, answer },
      dedupeKey: `module_answered:goal:${question.id}`,
      held: waits === 'ask',
    });
  deps.events.enqueue({
    goal: question.feature,
    kind: 'module_answered',
    summary:
      question.goal === null
        ? `module ${module} answered "${asked}": ${oneLine(answer)}`
        : `module ${module} answered #${question.goal}'s question "${asked}": ${oneLine(answer)}`,
    payload: { module: -question.module, question: question.id, goal: question.goal, answer },
    dedupeKey: `module_answered:${question.id}`,
  });
}

const answerQuestion: SupervisorToolFactory = (ctx) => ({
  description:
    'Answer a question a feature put to you, where the module’s conventions settle it. Say with `basis` what ' +
    'the answer rests on, quoted: the operator reads it, and can put it right. Answer only what you know: a guess ' +
    'is a forward_question. The asker hears it.',
  inputSchema: toolSchema(answerSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'answer_question', answerSchema, args);
    if (!parsed.ok) return parsed.result;
    const { question: id, answer, basis, reason } = parsed.value;
    const own = ownQuestion(ctx, 'answer_question', id);
    if (!own.ok) return own.result;
    const rests = checkBasis(ctx.deps, basis);
    if (!rests.ok) return refuse(ctx, 'answer_question', rests.error);
    const root = workerRoot(ctx.deps, own.question);
    ctx.deps.store.modules.settle(id, 'answered', answer, null);
    answerGiven(ctx.deps, {
      by: ctx.caller.goal,
      question: own.question,
      goal: own.question.goal ?? own.question.feature,
      answer,
      basis: rests.basis,
      root,
    });
    answered(ctx.deps, own.question, name(ctx), answer, root?.worker?.kind ?? null);
    feedRow(ctx, 'decided', `answered feature #${own.question.feature}: ${oneLine(answer)} — ${reason}`);
    return done({ answered: id, feature: own.question.feature, goal: own.question.goal });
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
      'Pass a question you cannot answer on to the operator, as a card on the goal that asked it, or on the feature ' +
      'where it is the feature’s own. Its answer reaches the asker, and you, as operator_answered. Say with `gap` ' +
      `what was missing that it had to be asked — one of: ${gapLabelsText(labels, false)} — with one line, and \`source\` where it should have come from.`,
    inputSchema: toolSchema(schema),
    handler: (args) => {
      const parsed = parseArgs(ctx, 'forward_question', schema, args);
      if (!parsed.ok) return parsed.result;
      const { question: id, note, gap, reason } = parsed.value;
      const own = ownQuestion(ctx, 'forward_question', id);
      if (!own.ok) return own.result;
      const by = `module ${name(ctx)}`;
      const checked = checkGap(labels, gap, by, false);
      if (!checked.ok) return refuse(ctx, 'forward_question', `gap: ${checked.error}`);
      const { choice, source } = checked.value;
      const label = settleChoice(labels, choice);
      forwardModuleQuestion(ctx.deps, own.question, reason, note, { label, line: choice.line, by, source });
      feedRow(
        ctx,
        'asked',
        `passed a question to the operator (gap: ${label}): ${oneLine(own.question.prompt)} — ${reason}`,
      );
      return done({ forwarded: id, gap: label });
    },
  };
};

const notifySchema = z.object({
  feature: z.number().int().min(1).describe('A feature under this module.'),
  note: z.string().trim().min(1).max(NOTE_MAX).describe('What that feature’s supervisor should know. It decides.'),
  reason: reasonField,
});

const notifyFeature: SupervisorToolFactory = (ctx) => ({
  description:
    'Tell one feature’s supervisor in this module something it should weigh — where its feature drifts from the ' +
    'module’s conventions, a conflict with another feature. It is woken with a module_note and decides for itself.',
  inputSchema: toolSchema(notifySchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'notify_feature', notifySchema, args);
    if (!parsed.ok) return parsed.result;
    const { feature, note, reason } = parsed.value;
    if (!liveFeaturesOf(ctx.deps, ctx.caller.goal).includes(feature))
      return refuse(ctx, 'notify_feature', `#${feature} is not a live feature in module ${name(ctx)}`);
    ctx.deps.events.enqueue({
      goal: feature,
      kind: 'module_note',
      summary: oneLine(note),
      payload: { module: ctx.caller.goal, note },
    });
    feedRow(ctx, 'decided', `told feature #${feature}: ${oneLine(note)} — ${reason}`);
    return done({ told: feature });
  },
});

const notifyGoalSchema = z.object({
  goal: z.number().int().min(1).describe('A live goal whose feature is in this module.'),
  note: z.string().trim().min(1).max(NOTE_MAX).describe('What that goal’s supervisor should know. It decides.'),
  basis: basisField,
  reason: reasonField,
});

const notifyGoal: SupervisorToolFactory = (ctx) => ({
  description:
    'Tell one goal’s supervisor directly where its work drifts from the module’s conventions. It is woken with a ' +
    'module_note and decides for itself; its feature’s supervisor is told too.',
  inputSchema: toolSchema(notifyGoalSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'notify_goal', notifyGoalSchema, args);
    if (!parsed.ok) return parsed.result;
    const { goal, note, basis, reason } = parsed.value;
    const { deps, caller } = ctx;
    const feature = liveFeatureOf(deps, goal);
    if (feature === null || liveModuleOf(deps, feature) !== caller.goal)
      return refuse(ctx, 'notify_goal', `#${goal} is not a live goal under a feature in module ${name(ctx)}`);
    const rests = checkBasis(deps, basis);
    if (!rests.ok) return refuse(ctx, 'notify_goal', rests.error);
    recordGuidance(deps, { by: caller.goal, goal, kind: 'note', said: note, basis: rests.basis });
    deps.events.enqueue({
      goal,
      kind: 'module_note',
      summary: `module ${name(ctx)}: ${oneLine(note)}`,
      payload: { module: caller.goal, feature, note },
    });
    deps.events.enqueue({
      goal: feature,
      kind: 'module_note',
      summary: `module ${name(ctx)} told #${goal}: ${oneLine(note)}`,
      payload: { module: caller.goal, goal, note },
    });
    feedRow(ctx, 'decided', `told #${goal} (feature #${feature}): ${oneLine(note)} — ${reason}`);
    return done({ told: goal, feature });
  },
});

const docSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1)
    .max(DOC_CHANGE_MAX)
    .describe('The module document’s whole new text, as it should read in the repository.'),
  source: z.string().trim().min(1).max(NOTE_MAX).describe('Where the decision comes from: the card, the call, the PR.'),
  reason: reasonField,
});

const suggestDocChange: SupervisorToolFactory = (ctx) => ({
  description:
    'Suggest a new text for the module’s document, once a decision has settled, as a card for the operator with ' +
    'its source. Nothing is written: accepting asks the operator to commit it; you hear the answer.',
  inputSchema: toolSchema(docSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'suggest_doc_change', docSchema, args);
    if (!parsed.ok) return parsed.result;
    const { text, source, reason } = parsed.value;
    const { deps, caller } = ctx;
    const module = moduleFor(deps, caller.goal);
    if (module === null) return refuse(ctx, 'suggest_doc_change', 'this supervisor has no module');
    const now = readModuleDoc(deps.config.repoRoot, module.doc, Number.MAX_SAFE_INTEGER);
    if (now.kind === 'read' && now.text.trim() === text.trim())
      return refuse(ctx, 'suggest_doc_change', `${module.doc} already reads that way`);
    const full = cardLimitRefusal(deps, caller.goal);
    if (full !== null) return refuse(ctx, 'suggest_doc_change', full);
    const escalation = deps.escalations.create({
      type: 'answer_question',
      prompt: [
        `Change ${module.doc}, the document of module ${module.name}?`,
        '',
        `Why: ${reason}`,
        `Source: ${source}`,
        '',
        'Accepting writes nothing: commit the text below to the file yourself. The module’s supervisor hears ' +
          'your answer.',
        '',
        'Proposed text:',
        '',
        text,
      ].join('\n'),
      context: {
        supervisor: { goal: caller.goal, kind: 'doc_change' },
        options: ['Accept', 'Decline'],
        docChange: {
          module: module.name,
          doc: module.doc,
          before: now.kind === 'read' ? now.text : '',
          text,
          source,
          reason,
        },
      },
    });
    feedRow(ctx, 'asked', `suggested a change to ${module.doc}: ${oneLine(reason)} (source: ${oneLine(source)})`);
    return done({ card: escalation.id, means: 'Nothing is written; the operator commits it if they accept.' });
  },
});

const moduleAskOperator: SupervisorToolFactory = (ctx) => ({
  ...askOperator(ctx),
  description:
    'Raise one card for the operator about the module itself — a conflict between features, or between a feature ' +
    'and a company goal — naming its source. The answer reaches you as operator_answered. You hold at most three ' +
    'open cards.',
});

const notesSchema = z.object({
  notes: z
    .string()
    .describe(
      `The module's working notes — its decisions on architecture and conventions not yet in its document, what ` +
        `you watch, what you raised — replacing the whole of what was there, at most ${NOTES_MAX} characters. ` +
        'Every feature in the module is handed these on each wake.',
    ),
  reason: reasonField,
});

const moduleNotesWrite: SupervisorToolFactory = (ctx) => ({
  description:
    `Replace the module's notes whole, at most ${NOTES_MAX} characters. A change wakes every feature in the ` +
    'module with a module_note, so rewrite them only when a decision changed.',
  inputSchema: toolSchema(notesSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'notes_write', notesSchema, args);
    if (!parsed.ok) return parsed.result;
    const { notes, reason } = parsed.value;
    const write = writeBossNotes(ctx.deps, ctx.caller.goal, notes, reason, 'supervisor');
    if (!write.written && write.why === 'too_long')
      return refuse(ctx, 'notes_write', `the notes are ${notes.length} characters; the most is ${NOTES_MAX}`);
    if (!write.written)
      return done({ written: false, means: 'The notes already read that way; no feature was woken.' });
    feedRow(ctx, 'decided', `notes rewritten: ${reason}`);
    return done({ written: true, length: notes.length, told: write.told });
  },
});

const MODULE_TOOLS: Record<ModuleToolName, SupervisorToolFactory> = {
  module_read: moduleRead,
  answer_question: answerQuestion,
  forward_question: forwardQuestionTool,
  notify_feature: notifyFeature,
  notify_goal: notifyGoal,
  suggest_doc_change: suggestDocChange,
  ask_operator: moduleAskOperator,
  card_withdraw: cardWithdraw,
  timer_set: timerSet,
  read_try: readTry,
  question_ask: questionAsk,
  script_write: scriptWrite,
  read_register: readRegister,
  read_change: readChange,
  read_stop: readStop,
  notes_write: moduleNotesWrite,
  case_write: caseWrite,
  finding_write: findingWrite,
  explain_step_in: explainStepIn,
  hold,
};

export function buildModuleTools(deps: SupervisorDeps, caller: SupervisorCaller): McpTool[] {
  const ctx = { deps, caller };
  return MODULE_TOOL_NAMES.map((name) => ({ name, ...MODULE_TOOLS[name](ctx) }));
}
