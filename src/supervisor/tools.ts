import { localQueueAdd } from './tools/localQueueAdd.js';
import type { McpTool } from '../mcp/protocol.js';
import type { SupervisorKind } from '../sources/sources.js';
import type { SupervisorDeps } from './deps.js';
import { isFleet } from './fleet.js';
import { isEnvironment } from './environment.js';
import { buildEnvironmentTools, ENVIRONMENT_TOOL_NAMES } from './environmentTools.js';
import { isFeature } from './feature/features.js';
import { buildFeatureTools, FEATURE_TOOL_NAMES } from './feature/featureTools.js';
import { buildFleetTools, FLEET_TOOL_NAMES } from './fleetTools.js';
import { isModuleKey } from './module/moduleKey.js';
import { buildModuleTools, MODULE_TOOL_NAMES } from './module/moduleTools.js';
import type { SupervisorCaller, SupervisorToolFactory } from './tools/context.js';
import { answerQuestion, forwardQuestionTool } from './guidance/questionTools.js';
import { askOperator } from './tools/askOperator.js';
import { goalRead } from './tools/goalRead.js';
import { cardWithdraw } from './tools/cardWithdraw.js';
import { hold } from './tools/hold.js';
import { planSignoff } from './tools/planSignoff.js';
import { labelGap } from './tools/labelGap.js';
import { labelSendBack } from './tools/labelSendBack.js';
import { menuPick } from './tools/menuPick.js';
import { notesWrite } from './tools/notesWrite.js';
import { openConversation } from './tools/openConversation.js';
import { proofPlanWrite } from './tools/proofPlanWrite.js';
import { runAgent } from './tools/runAgent.js';
import { shelveWorker } from './tools/shelveWorker.js';
import { timerSet } from './tools/timerSet.js';
import { readChange, readRegister, readStop } from './tools/standingReadTools.js';
import { readHandUp } from './tools/readHandUp.js';
import { explainStepIn } from './stepIns/explainStepIn.js';
import { verdictPropose } from './tools/verdictPropose.js';
import { previewDecide } from './tools/previewDecide.js';
import { reviewDecide } from './tools/reviewDecide.js';

// → docs/spec/supervisor.md#tools

export const SUPERVISOR_TOOL_NAMES = [
  'goal_read',
  'menu_pick',
  'run_agent',
  'local_queue_add',
  'preview_decide',
  'review_decide',
  'answer_question',
  'forward_question',
  'ask_operator',
  'card_withdraw',
  'open_conversation',
  'timer_set',
  'read_register',
  'read_change',
  'read_stop',
  'read_hand_up',
  'proof_plan_write',
  'verdict_propose',
  'plan_signoff',
  'notes_write',
  'shelve_worker',
  'label_send_back',
  'label_gap',
  'explain_step_in',
  'hold',
] as const;

export type SupervisorToolName = (typeof SUPERVISOR_TOOL_NAMES)[number];

const SUPERVISOR_TOOLS: Record<SupervisorToolName, SupervisorToolFactory> = {
  goal_read: goalRead,
  menu_pick: menuPick,
  run_agent: runAgent,
  local_queue_add: localQueueAdd,
  preview_decide: previewDecide,
  review_decide: reviewDecide,
  answer_question: answerQuestion,
  forward_question: forwardQuestionTool,
  ask_operator: askOperator,
  card_withdraw: cardWithdraw,
  open_conversation: openConversation,
  timer_set: timerSet,
  read_register: readRegister,
  read_change: readChange,
  read_stop: readStop,
  read_hand_up: readHandUp,
  proof_plan_write: proofPlanWrite,
  verdict_propose: verdictPropose,
  plan_signoff: planSignoff,
  notes_write: notesWrite,
  shelve_worker: shelveWorker,
  label_send_back: labelSendBack,
  label_gap: labelGap,
  explain_step_in: explainStepIn,
  hold,
};

export function buildSupervisorTools(deps: SupervisorDeps, caller: SupervisorCaller): McpTool[] {
  const ctx = { deps, caller };
  return SUPERVISOR_TOOL_NAMES.map((name) => ({ name, ...SUPERVISOR_TOOLS[name](ctx) }));
}

/** Which kind of supervisor a key is. */
export function supervisorKind(deps: SupervisorDeps, goal: number): SupervisorKind {
  if (isFleet(goal)) return 'fleet';
  if (isEnvironment(goal)) return 'environment';
  if (isModuleKey(goal)) return 'module';
  return isFeature(deps, goal) ? 'feature' : 'goal';
}

/** The tools a wake is served: the fleet supervisor's own, a module's, a feature's, or a goal's. → docs/spec/fleet-supervisor.md#tools */
export function toolsFor(deps: SupervisorDeps, caller: SupervisorCaller): McpTool[] {
  if (isFleet(caller.goal)) return buildFleetTools(deps, caller);
  if (isEnvironment(caller.goal)) return buildEnvironmentTools(deps, caller);
  if (isModuleKey(caller.goal)) return buildModuleTools(deps, caller);
  if (isFeature(deps, caller.goal)) return buildFeatureTools(deps, caller);
  return buildSupervisorTools(deps, caller);
}

export function toolNamesFor(goal: number, feature = false): readonly string[] {
  if (isEnvironment(goal)) return ENVIRONMENT_TOOL_NAMES;
  if (isModuleKey(goal)) return MODULE_TOOL_NAMES;
  if (feature) return FEATURE_TOOL_NAMES;
  return isFleet(goal) ? FLEET_TOOL_NAMES : SUPERVISOR_TOOL_NAMES;
}
