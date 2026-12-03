import type { AgentManager } from '../agents/agentManager.js';
import { oneLine } from '../asks/lines.js';
import { supervisorMark } from '../escalation/context.js';
import type { EscalationInbox } from '../escalation/escalationInbox.js';
import type { ErrorRecorder } from '../errorLog.js';
import { issueSubtreeNumber } from '../issueOrigins.js';
import type { Store } from '../store/store.js';
import type { QueueItem } from '../dispatcher/dispatcher.js';
import type { Escalation, Shelf } from '../types.js';
import type { SupervisorEvents } from './events.js';

// → docs/spec/15-shelving.md

export type ShelfAgents = Pick<AgentManager, 'kill' | 'isLive' | 'limitedAgentIds' | 'stallDeadlines'>;

export interface WaitingWorker {
  agentId: string;
  taskId: string;
  title: string;
  originRef: string;
  escalation: Escalation;
  waitedMinutes: number;
}

const PROMPT_MAX = 160;

/** A worker's own question: not a permission request, a block, or a card of a supervisor's. */
function isWorkerQuestion(e: Escalation): boolean {
  return (
    e.agentId !== null &&
    e.context.permission === undefined &&
    e.context.blocked === undefined &&
    supervisorMark(e.context) === null
  );
}

/** The live workers on a goal parked on a question of their own, longest waiting first. */
export function waitingWorkers(store: Store, agents: ShelfAgents, goal: number, now: Date): WaitingWorker[] {
  const limited = new Set(agents.limitedAgentIds());
  const stalled = new Set(agents.stallDeadlines().map((s) => s.agentId));
  const out: WaitingWorker[] = [];
  for (const e of store.escalations.listOpenEscalations()) {
    if (!isWorkerQuestion(e)) continue;
    const agentId = e.agentId!;
    if (limited.has(agentId) || stalled.has(agentId) || !agents.isLive(agentId)) continue;
    const agent = store.agents.getAgent(agentId);
    if (agent?.status !== 'waiting') continue;
    const task = store.tasks.getTask(agent.taskId);
    if (!task?.originRef || issueSubtreeNumber(task.originRef) !== goal) continue;
    const waitedMinutes = Math.max(0, Math.floor((now.getTime() - Date.parse(e.createdAt)) / 60_000));
    out.push({
      agentId,
      taskId: task.id,
      title: task.title.split('\n')[0]?.trim() ?? task.title,
      originRef: task.originRef,
      escalation: e,
      waitedMinutes,
    });
  }
  return out.sort((a, b) => b.waitedMinutes - a.waitedMinutes);
}

interface ShelveDeps {
  store: Store;
  agents: ShelfAgents;
  escalations: EscalationInbox;
}

/**
 * Stops a waiting worker and holds its work: the shelf row first, so the kill's dismissal of its question
 * is known to be a shelving, then the kill, then the question again as a card of the supervisor's.
 */
export function shelveWorker(
  deps: ShelveDeps,
  worker: WaitingWorker,
  goal: number,
  reason: string,
): { ok: true; shelf: Shelf } | { ok: false; error: string } {
  const { store } = deps;
  const agent = store.agents.getAgent(worker.agentId);
  const task = store.tasks.getTask(worker.taskId);
  if (!agent || !task) return { ok: false, error: `worker ${worker.agentId} has no record` };
  if (store.shelves.openForOrigin(worker.originRef))
    return { ok: false, error: `${worker.originRef} is already shelved` };
  const asked = worker.escalation;
  const shelf = store.shelves.shelve({
    goal,
    originRef: worker.originRef,
    branch: task.branch,
    cwd: agent.cwd,
    agentId: agent.id,
    taskId: task.id,
    sessionId: agent.sessionId,
    question: asked.prompt,
    reason,
  });
  if (!deps.agents.kill(agent.id)) {
    store.shelves.drop(shelf.id);
    return { ok: false, error: `worker ${agent.id} could not be stopped; it is no longer live` };
  }
  const card = deps.escalations.create({
    type: asked.type,
    prompt: asked.prompt,
    context: {
      ...asked.context,
      originRef: worker.originRef,
      supervisor: { goal, kind: 'shelved' },
      shelf: shelf.id,
      shelvedBecause: reason,
    },
    taskId: task.id,
  });
  store.shelves.setEscalation(shelf.id, card.id);
  store.decisions.recordDecision({
    cycleId: `shelf:${agent.id}`,
    action: { type: 'no_op', reason: `goal #${goal}'s supervisor shelved ${worker.originRef}: ${reason}` },
    outcome: 'executed',
    detail:
      `Shelved worker ${agent.id} after ${worker.waitedMinutes}m waiting on the operator. Its origin, branch and ` +
      `worktree ${agent.cwd} are held; answering card ${card.id} resumes it.`,
  });
  return { ok: true, shelf: store.shelves.get(shelf.id)! };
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
    rule: task.rule ?? null,
    reason: 'the operator answered the shelved worker’s question',
    shelf: { id: shelf.id },
  };
  if (task.kind === 'code' && task.branch !== null)
    return { type: 'dispatch_code_agent', branch: task.branch, ...common };
  return { type: 'dispatch_desk_agent', ...common };
}

function shelfSettled(store: Store, escalation: Escalation, how: 'answered' | 'dismissed'): void {
  const shelf = store.shelves.ofEscalation(escalation.id);
  if (shelf === null) return;
  if (how === 'dismissed') {
    store.shelves.drop(shelf.id);
    return;
  }
  const answered = store.shelves.answer(shelf.id, escalation.response ?? '');
  const action = answered?.status === 'answered' ? resumeAction(store, answered) : null;
  if (answered === null || action === null) {
    if (answered !== null) store.shelves.drop(answered.id);
    return;
  }
  store.supervisor.addPick({ goal: shelf.goal, key: null, action, note: null, reason: action.reason as string });
}

/** True when this escalation is a shelved worker's question the shelving itself dismissed. */
export function dismissedByShelving(store: Store, escalation: Escalation): boolean {
  if (escalation.agentId === null) return false;
  const shelf = store.shelves.ofAgent(escalation.agentId);
  return shelf !== null && shelf.escalationId !== escalation.id;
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
  agents: ShelfAgents;
  events: SupervisorEvents;
  errors: ErrorRecorder;
  minutes: () => number;
  upcoming: () => readonly QueueItem[] | null;
  now?: () => Date;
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

function enqueueWaiting(deps: WaitSourceDeps): void {
  const minutes = deps.minutes();
  if (minutes <= 0) return;
  const queued = (deps.upcoming() ?? []).filter((item) => item.status === 'waiting').length;
  if (queued === 0) return;
  const now = (deps.now ?? (() => new Date()))();
  const goals = new Set<number>();
  for (const e of deps.store.escalations.listOpenEscalations()) {
    if (e.agentId === null || e.taskId === null) continue;
    const goal = issueSubtreeNumber(deps.store.tasks.getTask(e.taskId)?.originRef ?? null);
    if (goal !== null && deps.store.supervisor.get(goal) !== null) goals.add(goal);
  }
  for (const goal of goals) {
    for (const w of waitingWorkers(deps.store, deps.agents, goal, now)) {
      if (w.waitedMinutes < minutes) continue;
      deps.events.enqueue({
        goal,
        kind: 'worker_waiting',
        summary:
          `${w.title} has waited ${w.waitedMinutes}m on the operator, and ${queued} item(s) wait for a slot: ` +
          `"${oneLine(w.escalation.prompt).slice(0, PROMPT_MAX)}"`,
        payload: {
          agentId: w.agentId,
          escalation: w.escalation.id,
          waitedMinutes: w.waitedMinutes,
          waitingForSlot: queued,
        },
        dedupeKey: `waiting:${w.escalation.id}`,
      });
    }
  }
}
