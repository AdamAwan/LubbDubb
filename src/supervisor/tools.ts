import type { McpTool } from '../mcp/protocol.js';
import type { SupervisorDeps } from './deps.js';
import type { SupervisorCaller, SupervisorToolFactory } from './tools/context.js';
import { askOperator } from './tools/askOperator.js';
import { goalRead } from './tools/goalRead.js';
import { hold } from './tools/hold.js';
import { menuPick } from './tools/menuPick.js';
import { notesWrite } from './tools/notesWrite.js';
import { openConversation } from './tools/openConversation.js';
import { proofPlanWrite } from './tools/proofPlanWrite.js';
import { runAgent } from './tools/runAgent.js';
import { shelveWorker } from './tools/shelveWorker.js';
import { timerSet } from './tools/timerSet.js';
import { verdictPropose } from './tools/verdictPropose.js';

// → docs/spec/02-supervisor.md#tools

export const SUPERVISOR_TOOL_NAMES = [
  'goal_read',
  'menu_pick',
  'run_agent',
  'ask_operator',
  'open_conversation',
  'timer_set',
  'proof_plan_write',
  'verdict_propose',
  'notes_write',
  'shelve_worker',
  'hold',
] as const;

export type SupervisorToolName = (typeof SUPERVISOR_TOOL_NAMES)[number];

const SUPERVISOR_TOOLS: Record<SupervisorToolName, SupervisorToolFactory> = {
  goal_read: goalRead,
  menu_pick: menuPick,
  run_agent: runAgent,
  ask_operator: askOperator,
  open_conversation: openConversation,
  timer_set: timerSet,
  proof_plan_write: proofPlanWrite,
  verdict_propose: verdictPropose,
  notes_write: notesWrite,
  shelve_worker: shelveWorker,
  hold,
};

export function buildSupervisorTools(deps: SupervisorDeps, caller: SupervisorCaller): McpTool[] {
  const ctx = { deps, caller };
  return SUPERVISOR_TOOL_NAMES.map((name) => ({ name, ...SUPERVISOR_TOOLS[name](ctx) }));
}
