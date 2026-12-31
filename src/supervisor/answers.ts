import { isLoginCard } from './loginGate.js';
import { oneLine } from '../asks/lines.js';
import { dismissalOf, supervisorMark } from '../escalation/context.js';
import type { EscalationInbox } from '../escalation/escalationInbox.js';
import { onGoalInstruction } from '../goalInstructions.js';
import { onHumanTaskSettled } from '../humanTaskSettle.js';
import { issueOriginId, issueSubtreeNumber } from '../issueOrigins.js';
import { storedGoalOfOrigin } from './sources.js';
import { onPlanReleased, type PlanRelease } from '../plans/planApproval.js';
import { deciderLabel } from '../proposals/proposals.js';
import type { Config } from '../config/config.js';
import type { Store } from '../store/store.js';
import type { Escalation, HumanTask, IssueInstruction } from '../types.js';
import type { SupervisorEvents } from './events.js';
import { answeredCard } from './stepIns/record.js';
import { liveFeatureOf } from './feature/features.js';

// → docs/spec/reaching-the-operator.md#the-answer

const VERDICT_WORD: Record<HumanTask['status'], string> = {
  done: 'signed off',
  declined: 'declined',
  open: 'reopened',
};

const PROMPT_MAX = 120;

interface AnswerDeps {
  store: Store;
  config: Config;
  events: SupervisorEvents;
}

interface Answered {
  goal: number;
  summary: string;
  payload: Record<string, unknown> & { kind: string };
  dedupeKey: string;
}

function wordsOf(payload: Record<string, unknown>): string | null {
  for (const key of ['response', 'text', 'note']) {
    const value = payload[key];
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return null;
}

/** What the operator decided on a goal goes up to its live feature, and no further. → docs/spec/feature-supervisor.md#decisions-travel-up */
function relayDecision(deps: AnswerDeps, answered: Answered): void {
  const text = wordsOf(answered.payload);
  if (text === null) return;
  const context = answered.payload.context as Record<string, unknown> | undefined;
  if (typeof context?.feature === 'number') return;
  const feature = liveFeatureOf(deps, answered.goal);
  if (feature === null || feature === answered.goal) return;
  const part = typeof answered.payload.part === 'string' ? answered.payload.part : null;
  deps.events.enqueue({
    goal: feature,
    kind: 'goal_decision',
    summary: `#${answered.goal}${part === null ? '' : ` part ${part}`}: ${answered.summary}`,
    payload: { goal: answered.goal, part, from: answered.payload.kind, text },
    dedupeKey: `${answered.dedupeKey}:decision`,
  });
}

function answered(deps: AnswerDeps, input: Answered): void {
  deps.events.enqueue({ ...input, kind: 'operator_answered' });
  relayDecision(deps, input);
}

/** An ask on the goal that is not the supervisor's own — a plan to approve, a worker's question. */
function goalAskSettled(deps: AnswerDeps, escalation: Escalation, how: 'answered' | 'dismissed'): void {
  const task = escalation.taskId === null ? null : deps.store.tasks.getTask(escalation.taskId);
  const origin = escalation.context.originRef ?? task?.originRef ?? null;
  const goal = storedGoalOfOrigin(deps.store, origin);
  if (goal === null) return;
  if (issueSubtreeNumber(origin) === null && deps.store.supervisor.get(goal) === null) return;
  const settled = dismissalOf(escalation.context);
  if (settled !== null && settled.by !== 'operator') {
    deps.events.enqueue({
      goal,
      kind: 'world',
      summary: `the harness took down an ask nobody has to answer now: "${oneLine(escalation.prompt).slice(0, PROMPT_MAX)}" — ${settled.reason}`,
      payload: { kind: 'ask_settled', escalation: escalation.id, ref: origin },
      dedupeKey: `escalation:${escalation.id}:${how}`,
    });
    return;
  }
  const part = issueOriginId('part', origin)?.id ?? null;
  const asked = oneLine(escalation.prompt).slice(0, PROMPT_MAX);
  answered(deps, {
    goal,
    summary:
      how === 'answered' ? `ask answered: "${asked}" — ${oneLine(escalation.response)}` : `ask dismissed: "${asked}"`,
    payload: {
      kind: 'ask',
      type: escalation.type,
      escalation: escalation.id,
      response: escalation.response,
      ...(part === null ? {} : { part }),
    },
    dedupeKey: `escalation:${escalation.id}:${how}`,
  });
  moduleHears(deps.events, escalation, goal, how);
}

function escalationSettled(deps: AnswerDeps, escalation: Escalation, how: 'answered' | 'dismissed'): void {
  const mark = supervisorMark(escalation.context);
  if (mark === null) {
    goalAskSettled(deps, escalation, how);
    return;
  }
  if (dismissalOf(escalation.context)?.by !== 'supervisor')
    answered(deps, {
      goal: mark.goal,
      summary: markSummary(mark.kind, escalation, how),
      payload: {
        kind: mark.kind,
        escalation: escalation.id,
        response: escalation.response,
        context: escalation.context,
      },
      dedupeKey: `escalation:${escalation.id}:${how}`,
    });
  featureHears(deps.events, escalation, mark.goal, how);
  moduleHears(deps.events, escalation, mark.goal, how);
}

/** A question its module passed on: the module hears the operator's answer too. → docs/spec/module-supervisor.md#questions */
function moduleHears(
  events: SupervisorEvents,
  escalation: Escalation,
  goal: number,
  how: 'answered' | 'dismissed',
): void {
  const module = escalation.context.module;
  if (typeof module !== 'number' || module >= 0 || module === goal) return;
  const asked = oneLine(escalation.prompt).slice(0, PROMPT_MAX);
  events.enqueue({
    goal: module,
    kind: 'operator_answered',
    summary:
      how === 'answered'
        ? `#${goal}'s question "${asked}" answered: ${oneLine(escalation.response)}`
        : `#${goal}'s question "${asked}" dismissed`,
    payload: { kind: 'question', goal, escalation: escalation.id, response: escalation.response },
    dedupeKey: `escalation:${escalation.id}:${how}:module`,
  });
}

/** A goal's question its feature passed on: the feature hears the operator's answer too. → docs/spec/feature-supervisor.md#questions */
function featureHears(
  events: SupervisorEvents,
  escalation: Escalation,
  goal: number,
  how: 'answered' | 'dismissed',
): void {
  const feature = escalation.context.feature;
  if (typeof feature !== 'number' || feature === goal) return;
  const asked = oneLine(escalation.prompt).slice(0, PROMPT_MAX);
  events.enqueue({
    goal: feature,
    kind: 'operator_answered',
    summary:
      how === 'answered'
        ? `#${goal}'s question "${asked}" answered: ${oneLine(escalation.response)}`
        : `#${goal}'s question "${asked}" dismissed`,
    payload: { kind: 'question', goal, escalation: escalation.id, response: escalation.response },
    dedupeKey: `escalation:${escalation.id}:${how}:feature`,
  });
}

function markSummary(kind: string, escalation: Escalation, how: 'answered' | 'dismissed'): string {
  if (kind === 'shelved')
    return how === 'answered'
      ? `shelved worker's question answered: ${oneLine(escalation.response)} — its resume is queued`
      : 'shelved worker dismissed: its work is released to the fleet';
  return how === 'answered' ? `${kind} answered: ${oneLine(escalation.response)}` : `${kind} dismissed`;
}

function outcomeSettled(deps: AnswerDeps, task: HumanTask): void {
  const { store } = deps;
  if (task.kind !== 'outcome') return;
  const goal = issueSubtreeNumber(task.originRef);
  if (goal === null) return;
  if (task.status === 'declined')
    store.sendBacks.record({
      goal,
      kind: 'verdict',
      ref: `human_task:${task.id}:${task.resolvedAt ?? task.updatedAt}`,
      detail: task.resolution,
    });
  answered(deps, {
    goal,
    summary: `verdict ${VERDICT_WORD[task.status]}: ${oneLine(task.resolution) || 'no note'}`,
    payload: { kind: 'outcome', task: task.id, status: task.status, note: task.resolution },
    dedupeKey: `human_task:${task.id}`,
  });
}

function noteWritten(deps: AnswerDeps, instruction: IssueInstruction): void {
  const goal = issueSubtreeNumber(instruction.originRef);
  if (goal === null) return;
  answered(deps, {
    goal,
    summary: `note: ${oneLine(instruction.text)}`,
    payload: { kind: 'note', instruction: instruction.id, text: instruction.text },
    dedupeKey: `instruction:${instruction.id}`,
  });
}

/** A plan released in the cockpit reaches the goal as news, so a gate kept in notes lifts with it. → docs/spec/planning.md#a-release-is-news */
function planReleased(deps: AnswerDeps, release: PlanRelease): void {
  const goal = issueSubtreeNumber(release.plan.originRef);
  if (goal === null) return;
  const by = deciderLabel(release.by);
  const parts = release.parts.join(', ');
  const text =
    `The plan for #${goal} was released by ${by} at ${release.plan.updatedAt}: ` +
    `every part is now schedulable (${parts}). Workers rule plan-part starts on it are released work — ` +
    `do not ask to stop them, and lift any gate on these parts that your notes still hold.`;
  answered(deps, {
    goal,
    summary: `plan released by ${by}: ${parts}`,
    payload: { kind: 'plan_released', plan: release.plan.id, parts: release.parts, text },
    dedupeKey: `plan_released:${release.plan.id}:${release.plan.updatedAt}`,
  });
}

/** Turns what the operator settles — a card, a verdict, a note on a goal — into `operator_answered` events. */
export function wireOperatorAnswers(deps: AnswerDeps, escalations: EscalationInbox): void {
  escalations.on('answered', ({ escalation, routing }: { escalation: Escalation; routing: string }) => {
    if (routing === 'resolved_out_of_band' && supervisorMark(escalation.context)?.kind === 'not_waking') return;
    if (isLoginCard(escalation)) return;
    if (routing !== 'resolved_out_of_band') answeredCard(deps, escalation);
    escalationSettled(deps, escalation, 'answered');
  });
  escalations.on('dismissed', (escalation: Escalation) => {
    if (isLoginCard(escalation)) return;
    escalationSettled(deps, escalation, 'dismissed');
  });
  onHumanTaskSettled(deps.store, (task) => outcomeSettled(deps, task));
  onGoalInstruction(deps.store, (instruction) => noteWritten(deps, instruction));
  onPlanReleased(deps.store, (release) => planReleased(deps, release));
}
