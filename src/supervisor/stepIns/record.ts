import { writeGoalInstruction } from '../../goalInstructions.js';
import { issueConclusionOrigin } from '../../issueConclusion.js';
import { supervisorMark } from '../../escalation/context.js';
import type { Store } from '../../store/store.js';
import type { Escalation, IssueInstruction, StepIn } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import { isEnvironment } from '../environment.js';
import { liveFeatureOf } from '../feature/features.js';
import { isFleet } from '../fleet.js';
import { storedGoalOfOrigin } from '../sources.js';

// → docs/spec/step-ins.md#what-counts

/** The marked cards that are questions; the others are a sign-off or the harness's own news. */
const QUESTION_CARDS: ReadonlySet<string> = new Set(['card', 'conversation_fallback', 'shelved']);
const QUESTION_TYPES: ReadonlySet<string> = new Set(['answer_question', 'resolve_ambiguity']);

export function recordStepIn(store: Pick<Store, 'stepIns'>, stepIn: Omit<StepIn, 'id' | 'at' | 'fix'>): void {
  if (isFleet(stepIn.owner) || isEnvironment(stepIn.owner)) return;
  store.stepIns.record(stepIn);
}

function key(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

function isQuestion(store: Store, card: Escalation, mark: { kind: string } | null): boolean {
  if (mark !== null && !QUESTION_CARDS.has(mark.kind)) return false;
  if (!QUESTION_TYPES.has(card.type) || card.context.permission !== undefined) return false;
  return !store.escalations.hasProposal(card.id);
}

function goalOfCard(store: Store, card: Escalation): number | null {
  const task = card.taskId === null ? null : store.tasks.getTask(card.taskId);
  return storedGoalOfOrigin(store, card.context.originRef ?? task?.originRef ?? null);
}

/** The operator answered a card that was a question, not a sign-off. */
export function answeredCard(deps: Pick<SupervisorDeps, 'store' | 'config'>, card: Escalation): void {
  const { store } = deps;
  const mark = supervisorMark(card.context);
  if (!isQuestion(store, card, mark)) return;
  const goal = mark?.goal ?? goalOfCard(store, card);
  if (goal === null) return;
  const above = mark === null ? liveFeatureOf(deps, goal) : null;
  recordStepIn(store, {
    owner: key(card.context.module) ?? key(card.context.feature) ?? above ?? goal,
    goal: goal > 0 ? goal : null,
    kind: 'answered',
    subject: `escalation:${card.id}`,
    asked: card.prompt,
    said: card.response ?? '',
  });
}

/** Types the operator's words to an agent, and records that they had to. */
export function typeAsOperator(
  store: Store,
  agents: { isLive(id: string): boolean; respond(id: string, text: string): boolean },
  agentId: string,
  text: string,
): boolean {
  if (!agents.isLive(agentId)) return agents.respond(agentId, text);
  typedToAgent(store, agentId, text);
  return agents.respond(agentId, text);
}

/** The operator typed to an agent. Where a supervisor had its question, that supervisor was too slow or stuck. */
function typedToAgent(store: Store, agentId: string, text: string): void {
  const question = store.features.openQuestionOfAgent(agentId);
  if (question !== null) {
    const up = store.modules.openFrom(question.id);
    recordStepIn(store, {
      owner: up === null ? question.feature : -up.module,
      goal: question.goal,
      kind: 'answered_first',
      subject: up === null ? `feature_question:${question.id}` : `module_question:${up.id}`,
      asked: question.prompt,
      said: text,
    });
    return;
  }
  if (store.escalations.listOpenEscalations().some((e) => e.agentId === agentId)) return;
  const agent = store.agents.getAgent(agentId);
  const task = agent === null ? null : store.tasks.getTask(agent.taskId);
  const goal = storedGoalOfOrigin(store, task?.originRef ?? null);
  if (goal === null) return;
  const subject = `typed:${agentId}:${new Date().toISOString()}`;
  recordStepIn(store, { owner: goal, goal, kind: 'typed', subject, asked: null, said: text });
}

/** Leaves the operator's words on a goal, and records that they had to. */
export function leaveNote(store: Store, goal: number, text: string): IssueInstruction {
  const { instruction } = writeGoalInstruction(store, issueConclusionOrigin(goal), text);
  const subject = `instruct:${instruction.id}`;
  recordStepIn(store, { owner: goal, goal, kind: 'note', subject, asked: null, said: text });
  return instruction;
}
