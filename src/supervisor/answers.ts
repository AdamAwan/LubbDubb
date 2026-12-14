import { isLoginCard } from './loginGate.js';
import { oneLine } from '../asks/lines.js';
import { supervisorMark } from '../escalation/context.js';
import type { EscalationInbox } from '../escalation/escalationInbox.js';
import { onGoalInstruction } from '../goalInstructions.js';
import { onHumanTaskSettled } from '../humanTaskSettle.js';
import { issueSubtreeNumber } from '../issueOrigins.js';
import type { Store } from '../store/store.js';
import type { Escalation, HumanTask, IssueInstruction } from '../types.js';
import type { SupervisorEvents } from './events.js';

// → docs/spec/reaching-the-operator.md#the-answer

const VERDICT_WORD: Record<HumanTask['status'], string> = {
  done: 'signed off',
  declined: 'declined',
  open: 'reopened',
};

const PROMPT_MAX = 120;

/** An ask on the goal that is not the supervisor's own — a plan to approve, a worker's question. */
function goalAskSettled(
  store: Store,
  events: SupervisorEvents,
  escalation: Escalation,
  how: 'answered' | 'dismissed',
): void {
  const task = escalation.taskId === null ? null : store.tasks.getTask(escalation.taskId);
  const goal = issueSubtreeNumber(escalation.context.originRef ?? task?.originRef ?? null);
  if (goal === null) return;
  const asked = oneLine(escalation.prompt).slice(0, PROMPT_MAX);
  events.enqueue({
    goal,
    kind: 'operator_answered',
    summary:
      how === 'answered' ? `ask answered: "${asked}" — ${oneLine(escalation.response)}` : `ask dismissed: "${asked}"`,
    payload: { kind: 'ask', type: escalation.type, escalation: escalation.id, response: escalation.response },
    dedupeKey: `escalation:${escalation.id}:${how}`,
  });
}

function escalationSettled(
  store: Store,
  events: SupervisorEvents,
  escalation: Escalation,
  how: 'answered' | 'dismissed',
): void {
  const mark = supervisorMark(escalation.context);
  if (mark === null) {
    goalAskSettled(store, events, escalation, how);
    return;
  }
  events.enqueue({
    goal: mark.goal,
    kind: 'operator_answered',
    summary: markSummary(mark.kind, escalation, how),
    payload: { kind: mark.kind, escalation: escalation.id, response: escalation.response, context: escalation.context },
    dedupeKey: `escalation:${escalation.id}:${how}`,
  });
  featureHears(events, escalation, mark.goal, how);
  moduleHears(events, escalation, mark.goal, how);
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

function outcomeSettled(store: Store, events: SupervisorEvents, task: HumanTask): void {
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
  events.enqueue({
    goal,
    kind: 'operator_answered',
    summary: `verdict ${VERDICT_WORD[task.status]}: ${oneLine(task.resolution) || 'no note'}`,
    payload: { kind: 'outcome', task: task.id, status: task.status, note: task.resolution },
    dedupeKey: `human_task:${task.id}`,
  });
}

function noteWritten(events: SupervisorEvents, instruction: IssueInstruction): void {
  const goal = issueSubtreeNumber(instruction.originRef);
  if (goal === null) return;
  events.enqueue({
    goal,
    kind: 'operator_answered',
    summary: `note: ${oneLine(instruction.text)}`,
    payload: { kind: 'note', instruction: instruction.id, text: instruction.text },
    dedupeKey: `instruction:${instruction.id}`,
  });
}

/** Turns what the operator settles — a card, a verdict, a note on a goal — into `operator_answered` events. */
export function wireOperatorAnswers(store: Store, escalations: EscalationInbox, events: SupervisorEvents): void {
  escalations.on('answered', ({ escalation, routing }: { escalation: Escalation; routing: string }) => {
    if (routing === 'resolved_out_of_band' && supervisorMark(escalation.context)?.kind === 'not_waking') return;
    if (isLoginCard(escalation)) return;
    escalationSettled(store, events, escalation, 'answered');
  });
  escalations.on('dismissed', (escalation: Escalation) => {
    if (isLoginCard(escalation)) return;
    escalationSettled(store, events, escalation, 'dismissed');
  });
  onHumanTaskSettled(store, (task) => outcomeSettled(store, events, task));
  onGoalInstruction(store, (instruction) => noteWritten(events, instruction));
}
