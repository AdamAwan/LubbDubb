import type { Store } from '../store/store.js';
import type { Decision, SupervisorPick, Task } from '../types.js';
import type { TracePayload, TraceStep } from '../wire.js';

// → docs/spec/06-feed.md#the-trace

const SUBJECT = /^(task|decision|pick):(.+)$/;
const EVENTS_SHOWN = 4;

interface Links {
  task: Task | null;
  decision: Decision | null;
  pick: SupervisorPick | null;
}

/** What `of` names, and what it links to: the decision that started a task, the pick that decision settled. */
function resolve(store: Store, of: string): Links | null {
  const [, kind, id] = SUBJECT.exec(of) ?? [];
  if (kind === undefined || id === undefined) return null;
  if (kind === 'task') {
    const task = store.tasks.getTask(id);
    if (task === null) return null;
    const decision = store.decisions.decisionForTask(id);
    return { task, decision, pick: decision === null ? null : store.supervisor.pickForDecision(decision.id) };
  }
  if (kind === 'decision') {
    const decision = store.decisions.getDecision(id);
    if (decision === null) return null;
    return { task: taskOf(store, decision), decision, pick: store.supervisor.pickForDecision(decision.id) };
  }
  const pick = /^\d+$/.test(id) ? store.supervisor.getPick(Number(id)) : null;
  if (pick === null) return null;
  const decision = pick.decisionId === null ? null : store.decisions.getDecision(pick.decisionId);
  return { task: decision === null ? null : taskOf(store, decision), decision, pick };
}

function taskOf(store: Store, decision: Decision): Task | null {
  const id = store.decisions.taskOfDecision(decision.id);
  return id === null ? null : store.tasks.getTask(id);
}

function goalOf(links: Links): number | null {
  if (links.pick !== null) return links.pick.goal;
  const origin = links.task?.originRef ?? (links.decision?.action.originRef as string | undefined) ?? null;
  const goal = /^issue:(\d+)(?::|$)/.exec(origin ?? '')?.[1];
  return goal === undefined ? null : Number(goal);
}

function step(partial: Omit<TraceStep, 'said' | 'detail' | 'tone'> & Partial<TraceStep>): TraceStep {
  return { detail: null, said: null, tone: 'done', ...partial };
}

function offered({ decision, pick }: Links): TraceStep[] {
  if (pick !== null && pick.key === null)
    return [step({ actor: 'supervisor', at: null, title: 'A worker of the supervisor’s own', tone: 'context' })];
  const action = decision?.action;
  const rule = decision?.rule ?? null;
  if (action === undefined && pick === null) return [];
  return [
    step({
      actor: 'rules',
      at: null,
      title: rule === null ? 'Offered by the rules' : `Rule ${rule} offered it`,
      detail: [action?.reason, pick?.key].filter((s) => s !== undefined && s !== null).join(' · ') || null,
      tone: 'context',
    }),
  ];
}

function woke(store: Store, pick: SupervisorPick): TraceStep[] {
  const wake = pick.wakeId === null ? null : store.supervisor.getWake(pick.wakeId);
  if (wake === null) return [];
  const events = store.supervisor.eventsOfWake(wake.wakeId);
  const shown = events.slice(0, EVENTS_SHOWN).map((e) => e.summary);
  if (events.length > EVENTS_SHOWN) shown.push(`and ${events.length - EVENTS_SHOWN} more`);
  return [
    step({
      actor: 'supervisor',
      at: wake.startedAt,
      title: `Supervisor #${pick.goal} woke`,
      detail: shown.length === 0 ? 'Woken with no new events' : `Woken by: ${shown.join('; ')}`,
    }),
  ];
}

function picked(pick: SupervisorPick): TraceStep {
  return step({
    actor: 'supervisor',
    at: pick.createdAt,
    title: pick.key === null ? `Supervisor #${pick.goal} chose to run a worker` : `Supervisor #${pick.goal} picked it`,
    said: pick.reason,
    detail: pick.note === null ? null : `Note for the worker: ${pick.note}`,
  });
}

function decided(links: Links): TraceStep[] {
  const { decision, pick } = links;
  if (decision === null) {
    if (pick === null) return [];
    if (pick.status === 'pending')
      return [step({ actor: 'executor', at: null, title: 'Waiting for a cycle to run it', tone: 'waiting' })];
    return [
      step({ actor: 'executor', at: pick.closedAt, title: 'It was dropped', detail: pick.detail, tone: 'refused' }),
    ];
  }
  const words = { executed: 'ran it', deferred: 'deferred it', rejected: 'refused it', skipped: 'skipped it' };
  return [
    step({
      actor: 'executor',
      at: decision.createdAt,
      title: `Cycle ${decision.cycleId} ${words[decision.outcome]}`,
      detail: decision.detail,
      tone: decision.outcome === 'executed' ? 'done' : decision.outcome === 'deferred' ? 'waiting' : 'refused',
    }),
  ];
}

function worked({ task, decision }: Links): TraceStep[] {
  if (task === null) return [];
  const facts = [task.status, task.agentId, task.branch].filter((s) => s !== null).join(' · ');
  const started = decision === null ? ' — started outside the decision log' : '';
  return [
    step({
      actor: 'worker',
      at: task.createdAt,
      title: `${task.title}${started}`,
      detail: decision === null && task.dispatchReason !== null ? `${facts} · ${task.dispatchReason}` : facts,
      tone: task.status === 'failed' || task.status === 'interrupted' ? 'refused' : 'done',
    }),
  ];
}

function told(store: Store, pick: SupervisorPick | null): TraceStep[] {
  if (pick === null || pick.status === 'pending') return [];
  const event = store.supervisor.eventByDedupe(`outcome:${pick.id}`);
  if (event === null) return [];
  return [
    event.deliveredAt === null
      ? step({
          actor: 'supervisor',
          at: null,
          title: `Supervisor #${pick.goal} is told when it next wakes`,
          detail: event.summary,
          tone: 'waiting',
        })
      : step({
          actor: 'supervisor',
          at: event.deliveredAt,
          title: `Supervisor #${pick.goal} was told`,
          detail: event.summary,
        }),
  ];
}

/** Why a worker, a decision or a pick happened, oldest step first; null where `of` names nothing. */
export function buildTrace(store: Store, of: string): TracePayload | null {
  const links = resolve(store, of);
  if (links === null) return null;
  const { pick, decision, task } = links;
  const steps = [
    ...offered(links),
    ...(pick === null ? [] : [...woke(store, pick), picked(pick)]),
    ...decided(links),
    ...worked(links),
    ...told(store, pick),
  ];
  return {
    of,
    goal: goalOf(links),
    taskId: task?.id ?? null,
    decisionId: decision?.id ?? null,
    pickId: pick?.id ?? null,
    steps,
  };
}
