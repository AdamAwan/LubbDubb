import { oneLine } from '../asks/lines.js';
import { supervisorMark } from '../escalation/context.js';
import { issueOriginRef } from '../issueOrigins.js';
import { storedGoalOfOrigin } from './sources.js';
import type { ToolCallResult } from '../mcp/protocol.js';
import type { Escalation } from '../types.js';
import type { SupervisorDeps } from './deps.js';
import { isIssueKey, isReserved, supervisorName } from './fleet.js';
import { isModuleKey } from './module/moduleKey.js';
import type { FeatureToolName } from './feature/featureTools.js';
import type { FleetToolName } from './fleetTools.js';
import type { ModuleToolName } from './module/moduleTools.js';
import type { SupervisorToolName } from './tools.js';
import { feedRow, refuse, type SupervisorToolContext } from './tools/context.js';

// → docs/spec/reaching-the-operator.md#a-card

const MAX_OPEN_CARDS = 3;

const CARD_KINDS: ReadonlySet<string> = new Set(['card', 'conversation_fallback', 'story_change']);

/** The cards their own supervisor may take down; every other kind is a record something else settles. */
export const WITHDRAWABLE_CARDS: ReadonlySet<string> = new Set(['card', 'conversation_fallback']);

type CardKind = 'card' | 'conversation_fallback';

interface CardInput {
  tool: SupervisorToolName | FleetToolName | FeatureToolName | ModuleToolName;
  kind: CardKind;
  prompt: string;
  options?: string[];
  recommend?: string;
  recommendWhy?: string;
  reason: string;
  /** What else waits on the answer; drawn on the card. → docs/spec/needs-you.md#what-an-author-must-say */
  blocking?: string;
  /** What the issue is, and what the operator must do. → docs/spec/needs-you.md#what-an-author-must-say */
  situation?: string;
  expected?: string;
  feedText: string;
}

function openCards(deps: Pick<SupervisorDeps, 'store'>, goal: number): Escalation[] {
  return deps.store.escalations.listOpenEscalations().filter((e) => {
    const mark = supervisorMark(e.context);
    return mark !== null && mark.goal === goal && CARD_KINDS.has(mark.kind);
  });
}

const listAsk = (e: Escalation): string => `${e.id} "${oneLine(e.prompt)}"`;

function cardRefusal(ctx: SupervisorToolContext, input: CardInput): string | null {
  const { options, recommend } = input;
  if (recommend !== undefined && options !== undefined && !options.includes(recommend))
    return `recommend "${recommend}" is not one of the options`;
  return cardLimitRefusal(ctx.deps, ctx.caller.goal);
}

/** Why a goal may not ask the operator one more thing — its open cards and its questions to its feature, together. */
export function cardLimitRefusal(deps: Pick<SupervisorDeps, 'store'>, goal: number): string | null {
  const open = openCards(deps, goal);
  const asked = deps.store.features.openQuestionsOfGoal(goal);
  const up = deps.store.modules.openQuestionsAsking(goal);
  const held = open.length + asked.length + up.length;
  if (held < MAX_OPEN_CARDS) return null;
  const listed = [
    ...open.map(listAsk),
    ...asked.map((q) => `question ${q.id} to feature #${q.feature} "${oneLine(q.prompt)}"`),
    ...up.map((q) => `a question with feature #${q.feature}'s module "${oneLine(q.prompt)}"`),
  ].join('; ');
  return `${supervisorName(goal)} already holds ${held} open cards: ${listed}`;
}

const QUOTED_PROMPT_MIN = 24;

const flatten = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase();

function onGoal(deps: Pick<SupervisorDeps, 'store'>, goal: number, e: Escalation): boolean {
  if (supervisorMark(e.context)?.goal === goal) return true;
  const task = e.taskId === null ? null : deps.store.tasks.getTask(e.taskId);
  return storedGoalOfOrigin(deps.store, e.context.originRef ?? task?.originRef ?? null) === goal;
}

/** Why an ask may not go to the operator: it names an ask already open on its goal. → docs/spec/reaching-the-operator.md#no-chasing */
export function chaseRefusal(
  deps: Pick<SupervisorDeps, 'store'>,
  goal: number,
  asked: readonly string[],
): string | null {
  if (isReserved(goal)) return null;
  const said = asked.join('\n');
  const flat = flatten(said);
  const named = deps.store.escalations.listOpenEscalations().filter((e) => {
    const quoted = flatten(e.prompt.split('\n')[0] ?? '');
    const names = said.includes(e.id) || (quoted.length >= QUOTED_PROMPT_MIN && flat.includes(quoted));
    return names && onGoal(deps, goal, e);
  });
  if (named.length === 0) return null;
  const shelve = isIssueKey(goal) && !deps.store.features.isFeature(goal);
  return (
    `this asks the operator to settle asks already on Needs you (${named.map(listAsk).join('; ')}); they see ` +
    'those already, so a second ask only doubles them. ' +
    (shelve ? 'Shelve a waiting worker (shelve_worker) so its slot goes to other work, move ' : 'Move ') +
    'the goal on around the wait, or hold. Ask only something new.'
  );
}

export function raiseCard(
  ctx: SupervisorToolContext,
  input: CardInput,
): { ok: true; escalation: Escalation } | { ok: false; result: ToolCallResult } {
  const refused = cardRefusal(ctx, input);
  if (refused !== null) return { ok: false, result: refuse(ctx, input.tool, refused) };
  const { goal } = ctx.caller;
  const escalation = ctx.deps.escalations.create({
    type: 'answer_question',
    prompt: input.prompt,
    context: {
      ...(isReserved(goal) || isModuleKey(goal) ? {} : { originRef: issueOriginRef('root', goal) }),
      supervisor: { goal, kind: input.kind },
      ...(input.options === undefined ? {} : { options: input.options }),
      ...(input.recommend === undefined ? {} : { recommend: input.recommend }),
      ...(input.recommendWhy === undefined ? {} : { recommendWhy: input.recommendWhy }),
      whyYou: oneLine(input.reason),
      ...(input.blocking === undefined ? {} : { blocking: oneLine(input.blocking) }),
      ...(input.situation === undefined ? {} : { situation: input.situation }),
      ...(input.expected === undefined ? {} : { expected: oneLine(input.expected) }),
    },
  });
  feedRow(ctx, 'asked', `${input.feedText} — ${input.reason}`);
  return { ok: true, escalation };
}
