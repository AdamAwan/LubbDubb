import type { Store } from '../store/store.js';
import type { Decision, SupervisorPick, Task } from '../types.js';
import type { TracePayload, TraceStep } from '../wire.js';

// → docs/spec/06-feed.md#the-trace

const SUBJECT = /^(task|decision|pick):(.+)$/;
const EVENTS_SHOWN = 4;

interface Links {
  task: Task | null;
  decision: Decision | null;
  deferrals: Decision[];
  pick: SupervisorPick | null;
}

/** What `of` names, and what it links to: the decision that started a task, the pick that decision ran. */
function resolve(store: Store, of: string): Links | null {
  const [, kind, id] = SUBJECT.exec(of) ?? [];
  if (kind === undefined || id === undefined) return null;
  if (kind === 'pick') return fromPick(store, id);
  const task = kind === 'task' ? store.tasks.getTask(id) : null;
  if (kind === 'task' && task === null) return null;
  const decision = kind === 'task' ? store.decisions.decisionForTask(id) : store.decisions.getDecision(id);
  if (decision === null) return task === null ? null : { task, decision, deferrals: [], pick: null };
  const { pickId } = store.decisions.linksOf(decision.id);
  const pick = pickId === null ? null : store.supervisor.getPick(pickId);
  return around(store, decision, pick, pick === null ? [] : store.decisions.decisionsOfPick(pick.id));
}

function fromPick(store: Store, id: string): Links | null {
  const pick = /^\d+$/.test(id) ? store.supervisor.getPick(Number(id)) : null;
  if (pick === null) return null;
  const decisions = store.decisions.decisionsOfPick(pick.id);
  return around(store, [...decisions].reverse().find((d) => d.outcome !== 'deferred') ?? null, pick, decisions);
}

function around(store: Store, decision: Decision | null, pick: SupervisorPick | null, all: Decision[]): Links {
  const deferrals = all.filter(
    (d) =>
      d.outcome === 'deferred' && d.id !== decision?.id && (decision === null || d.createdAt <= decision.createdAt),
  );
  const taskId = decision === null ? null : store.decisions.linksOf(decision.id).taskId;
  return { task: taskId === null ? null : store.tasks.getTask(taskId), decision, deferrals, pick };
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

function deferred({ deferrals }: Links): TraceStep[] {
  const last = deferrals.at(-1);
  if (last === undefined) return [];
  const times = deferrals.length === 1 ? 'once' : `${deferrals.length} times`;
  return [
    step({ actor: 'executor', at: last.createdAt, title: `Deferred ${times}`, detail: last.detail, tone: 'waiting' }),
  ];
}

function decided({ decision, pick }: Links): TraceStep[] {
  if (decision !== null) {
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
  if (pick === null) return [];
  if (pick.status === 'pending')
    return [step({ actor: 'executor', at: null, title: 'Waiting for a cycle to run it', tone: 'waiting' })];
  const ran = pick.status === 'executed';
  return [
    step({
      actor: 'executor',
      at: pick.closedAt,
      title: ran ? 'A cycle ran it' : 'It was dropped',
      detail: [pick.detail, ran ? 'its decision is no longer on record' : null].filter((s) => s !== null).join(' · '),
      tone: ran ? 'done' : 'refused',
    }),
  ];
}

function worked({ task, decision }: Links): TraceStep[] {
  if (task === null) return [];
  const facts = [task.status, task.agentId, task.branch].filter((s) => s !== null).join(' · ');
  const started = decision === null ? ' — no decision on record: started outside a cycle, or aged out' : '';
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
    ...deferred(links),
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
