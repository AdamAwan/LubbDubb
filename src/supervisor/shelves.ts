import type { AgentManager } from '../agents/agentManager.js';
import { oneLine } from '../asks/lines.js';
import type { QueueItem } from '../dispatcher/dispatcher.js';
import { supervisorMark } from '../escalation/context.js';
import type { EscalationInbox } from '../escalation/escalationInbox.js';
import type { ErrorRecorder } from '../errorLog.js';
import { issueSubtreeNumber } from '../issueOrigins.js';
import { firstLine } from '../primitives.js';
import type { Store } from '../store/store.js';
import type { Agent, Escalation, Shelf, Task } from '../types.js';
import type { SupervisorEvents } from './events.js';

// → docs/spec/shelving.md

export type ShelfAgents = Pick<
  AgentManager,
  'kill' | 'isLive' | 'limitedAgentIds' | 'stallDeadlines' | 'respond' | 'notify'
>;

export interface WaitingWorker {
  goal: number;
  agent: Agent;
  task: Task & { originRef: string };
  title: string;
  escalation: Escalation;
  waitedMinutes: number;
}

const PROMPT_MAX = 120;

/** A worker's own question: not a permission request, a block, or a card of a supervisor's. */
function isWorkerQuestion(e: Escalation): boolean {
  return (
    e.agentId !== null &&
    e.context.permission === undefined &&
    e.context.blocked === undefined &&
    supervisorMark(e.context) === null
  );
}

/** The worker behind a question, when it is live, parked on it, and on a goal. */
function workerOf(store: Store, agents: ShelfAgents, e: Escalation, now: Date): WaitingWorker | null {
  const agent = store.agents.getAgent(e.agentId!);
  if (agent?.status !== 'waiting' || !agents.isLive(agent.id)) return null;
  const task = store.tasks.getTask(agent.taskId);
  const goal = issueSubtreeNumber(task?.originRef ?? null);
  if (!task?.originRef || goal === null) return null;
  return {
    goal,
    agent,
    task: { ...task, originRef: task.originRef },
    title: firstLine(task.title) ?? task.title,
    escalation: e,
    waitedMinutes: Math.max(0, Math.floor((now.getTime() - Date.parse(e.createdAt)) / 60_000)),
  };
}

/** The live workers parked on a question of their own, on one goal or every goal, longest waiting first. */
export function waitingWorkers(store: Store, agents: ShelfAgents, now: Date, goal?: number): WaitingWorker[] {
  const parked = new Set([...agents.limitedAgentIds(), ...agents.stallDeadlines().map((s) => s.agentId)]);
  return store.escalations
    .listOpenEscalations()
    .filter((e) => isWorkerQuestion(e) && !parked.has(e.agentId!))
    .map((e) => workerOf(store, agents, e, now))
    .filter((w): w is WaitingWorker => w !== null && (goal === undefined || w.goal === goal))
    .sort((a, b) => b.waitedMinutes - a.waitedMinutes);
}

interface ShelveDeps {
  store: Store;
  agents: ShelfAgents;
  escalations: EscalationInbox;
}

/**
 * Stops a waiting worker and holds its work. Its question is handed to the supervisor before the kill,
 * so the kill, which dismisses a dead agent's questions, leaves it standing.
 */
export function shelveWorker(
  deps: ShelveDeps,
  worker: WaitingWorker,
  reason: string,
): { ok: true; shelf: Shelf } | { ok: false; error: string } {
  const { store } = deps;
  const { agent, task, escalation, goal } = worker;
  if (store.shelves.openForOrigin(task.originRef)) return { ok: false, error: `${task.originRef} is already shelved` };
  const shelf = store.shelves.shelve({
    goal,
    originRef: task.originRef,
    branch: task.branch,
    cwd: agent.cwd,
    agentId: agent.id,
    taskId: task.id,
    sessionId: agent.sessionId,
    question: escalation.prompt,
    escalationId: escalation.id,
    reason,
  });
  deps.escalations.reassign(escalation.id, null, { ...escalation.context, supervisor: { goal, kind: 'shelved' } });
  if (!deps.agents.kill(agent.id)) {
    deps.escalations.reassign(escalation.id, agent.id, escalation.context);
    store.shelves.drop(shelf.id);
    return { ok: false, error: `worker ${agent.id} could not be stopped; it is no longer live` };
  }
  store.decisions.recordDecision({
    cycleId: `shelf:${agent.id}`,
    action: { type: 'no_op', reason: `goal #${goal}'s supervisor shelved ${task.originRef}: ${reason}` },
    outcome: 'executed',
    detail:
      `Shelved worker ${agent.id} after ${worker.waitedMinutes}m waiting on the operator. Its origin, branch and ` +
      `worktree ${agent.cwd} are held; answering ${escalation.id} resumes it.`,
  });
  return { ok: true, shelf };
}

/** The free pick that resumes an answered shelf, ranked and cut to headroom like any other. */
function resumeAction(store: Store, shelf: Shelf): Record<string, unknown> | null {
  const task = store.tasks.getTask(shelf.taskId);
  if (!task) return null;
  const common = {
    title: task.title,
    prompt: 'Resume the shelved worker with the operator’s answer.',
    originRef: shelf.originRef,
    originTitle: task.originTitle,
    rule: 'supervisor-run',
    reason: 'the operator answered the shelved worker’s question',
    shelf: { id: shelf.id },
  };
  if (task.kind === 'code' && task.branch !== null) {
    const first = store.decisions.decisionForTask(task.id)?.action as
      { readOnly?: unknown; base?: unknown } | undefined;
    const checkout = { readOnly: first?.readOnly === true, base: typeof first?.base === 'string' ? first.base : null };
    return { type: 'dispatch_code_agent', branch: task.branch, ...checkout, ...common };
  }
  return { type: 'dispatch_desk_agent', ...common };
}

function shelfSettled(store: Store, escalation: Escalation, how: 'answered' | 'dismissed'): void {
  const shelf = store.shelves.ofEscalation(escalation.id);
  if (shelf === null) return;
  if (how === 'dismissed') {
    store.shelves.drop(shelf.id);
    return;
  }
  if (!store.shelves.answer(shelf.id, escalation.response ?? '')) return;
  const action = resumeAction(store, shelf);
  if (action === null) {
    store.shelves.drop(shelf.id);
    return;
  }
  store.supervisor.addPick({ goal: shelf.goal, key: null, action, note: null, reason: action.reason as string });
}

/** An answered shelf queues its resume; a dismissed one lets its origin go. */
export function wireShelves(store: Store, escalations: EscalationInbox, errors: ErrorRecorder): void {
  const settle = (escalation: Escalation, how: 'answered' | 'dismissed'): void => {
    if (supervisorMark(escalation.context)?.kind !== 'shelved') return;
    try {
      shelfSettled(store, escalation, how);
    } catch (err) {
      errors.record({
        source: 'runtime',
        message: `Shelf for ${escalation.id} could not be settled.`,
        detail: String(err),
      });
    }
  };
  escalations.on('answered', ({ escalation }: { escalation: Escalation }) => settle(escalation, 'answered'));
  escalations.on('dismissed', (escalation: Escalation) => settle(escalation, 'dismissed'));
}

interface WaitSourceDeps {
  store: Store;
  escalations: Pick<EscalationInbox, 'dismiss'>;
  agents: ShelfAgents;
  events: SupervisorEvents;
  errors: ErrorRecorder;
  minutes: () => number;
  upcoming: () => readonly QueueItem[] | null;
  now: () => Date;
}

/**
 * At each cycle's end: a worker that has waited past `supervisor.shelveAfterMinutes` while other work waits
 * for a slot is news for its goal's supervisor, once per question.
 */
export function wireWaitingWorkers(
  deps: WaitSourceDeps,
  cycles: { on(event: 'cycle:end', l: () => void): unknown },
): void {
  cycles.on('cycle:end', () => {
    try {
      releaseClosed(deps);
      enqueueWaiting(deps);
    } catch (err) {
      deps.errors.record({
        source: 'runtime',
        message: 'Waiting workers could not reach their supervisors.',
        detail: String(err),
      });
    }
  });
}

/** A shelf whose goal's issue has closed is let go: its card is dismissed, which drops it. */
function releaseClosed(deps: WaitSourceDeps): void {
  const issues = deps.store.world.getWorldBaseline()?.issues ?? [];
  for (const shelf of deps.store.shelves.open()) {
    if (issues.find((i) => i.number === shelf.goal)?.state !== 'closed') continue;
    if (shelf.escalationId !== null && deps.store.escalations.getEscalation(shelf.escalationId)?.status === 'open')
      deps.escalations.dismiss(shelf.escalationId, `goal #${shelf.goal} closed while its worker was shelved`);
    else deps.store.shelves.drop(shelf.id);
  }
}

function enqueueWaiting(deps: WaitSourceDeps): void {
  const minutes = deps.minutes();
  if (minutes <= 0) return;
  const queued = (deps.upcoming() ?? []).filter((item) => item.status === 'waiting').length;
  if (queued === 0) return;
  for (const w of waitingWorkers(deps.store, deps.agents, deps.now())) {
    if (w.waitedMinutes < minutes || deps.store.supervisor.get(w.goal) === null) continue;
    deps.events.enqueue({
      goal: w.goal,
      kind: 'worker_waiting',
      summary:
        `${w.title} has waited ${w.waitedMinutes}m on the operator, and ${queued} item(s) wait for a slot: ` +
        `"${oneLine(w.escalation.prompt).slice(0, PROMPT_MAX)}"`,
      payload: {
        agentId: w.agent.id,
        escalation: w.escalation.id,
        waitedMinutes: w.waitedMinutes,
        waitingForSlot: queued,
      },
      dedupeKey: `waiting:${w.escalation.id}`,
    });
  }
}
