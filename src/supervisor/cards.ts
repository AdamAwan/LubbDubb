import { oneLine } from '../asks/lines.js';
import { supervisorMark } from '../escalation/context.js';
import { issueOriginRef } from '../issueOrigins.js';
import type { ToolCallResult } from '../mcp/protocol.js';
import type { Escalation } from '../types.js';
import type { SupervisorDeps } from './deps.js';
import { isReserved, supervisorName } from './fleet.js';
import { isModuleKey } from './module/moduleKey.js';
import type { FeatureToolName } from './feature/featureTools.js';
import type { FleetToolName } from './fleetTools.js';
import type { ModuleToolName } from './module/moduleTools.js';
import type { SupervisorToolName } from './tools.js';
import { feedRow, refuse, type SupervisorToolContext } from './tools/context.js';

// → docs/spec/05-reaching-the-operator.md#a-card

const MAX_OPEN_CARDS = 3;

const CARD_KINDS: ReadonlySet<string> = new Set(['card', 'conversation_fallback', 'story_change']);

type CardKind = 'card' | 'conversation_fallback';

interface CardInput {
  tool: SupervisorToolName | FleetToolName | FeatureToolName | ModuleToolName;
  kind: CardKind;
  prompt: string;
  options?: string[];
  recommend?: string;
  reason: string;
  /** What else waits on the answer; drawn on the card. → docs/spec/11-needs-you.md#what-an-author-must-say */
  blocking?: string;
  /** What the issue is, and what the operator must do. → docs/spec/11-needs-you.md#what-an-author-must-say */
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

function cardPrompt(prompt: string, options: string[] | undefined, recommend: string | undefined): string {
  if (options === undefined || options.length === 0)
    return recommend === undefined ? prompt : `${prompt}\n\nRecommended: ${recommend}`;
  const lines = options.map((o) => `- ${o}${o === recommend ? ' (recommended)' : ''}`);
  return `${prompt}\n\n${lines.join('\n')}`;
}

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
    ...open.map((e) => `${e.id} "${oneLine(e.prompt)}"`),
    ...asked.map((q) => `question ${q.id} to feature #${q.feature} "${oneLine(q.prompt)}"`),
    ...up.map((q) => `a question with feature #${q.feature}'s module "${oneLine(q.prompt)}"`),
  ].join('; ');
  return `${supervisorName(goal)} already holds ${held} open cards: ${listed}`;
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
    prompt: cardPrompt(input.prompt, input.options, input.recommend),
    context: {
      ...(isReserved(goal) || isModuleKey(goal) ? {} : { originRef: issueOriginRef('root', goal) }),
      supervisor: { goal, kind: input.kind },
      ...(input.options === undefined ? {} : { options: input.options }),
      ...(input.recommend === undefined ? {} : { recommend: input.recommend }),
      whyYou: oneLine(input.reason),
      ...(input.blocking === undefined ? {} : { blocking: oneLine(input.blocking) }),
      ...(input.situation === undefined ? {} : { situation: input.situation }),
      ...(input.expected === undefined ? {} : { expected: oneLine(input.expected) }),
    },
  });
  feedRow(ctx, 'asked', `${input.feedText} — ${input.reason}`);
  return { ok: true, escalation };
}
