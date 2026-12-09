import type { Escalation, HumanTask, Proposal } from '../types.js';
import { issueSubtreeNumber } from '../issueOrigins.js';

// → docs/spec/25-insights.md#vitals

interface Datum {
  openedAt: string;
  settledAt: string | null;
  outcome: 'answered' | 'declined' | 'open';
  agentId: string | null;
  originRef: string | null;
}

/** A stretch in epoch ms; `to` null while it lasts. */
interface Stretch {
  from: number;
  to: number | null;
}

export interface AskRecord {
  kind: 'escalation' | 'human-task' | 'proposal';
  title: string;
  openedAt: string;
  settledAt: string | null;
  open: boolean;
  /** The worker parked on it, where one was. */
  agentId: string | null;
  /** The work it is about, where it names it. */
  originRef: string | null;
  /** When the operator had its goal snoozed, merged and in order; that time is not a wait. → docs/spec/44-snooze.md */
  snoozed?: Stretch[];
}

/** How long the ask waited on the operator up to `at`: raised to settled (or `at`), less the snoozed time. */
export function waitedMs(ask: AskRecord, at: number): number {
  const from = Date.parse(ask.openedAt);
  const to = Math.min(at, ask.settledAt === null ? at : Date.parse(ask.settledAt));
  return Math.max(0, to - from - snoozedWithin(ask.snoozed ?? [], from, to));
}

/** The snoozed part of `[from, to]`. */
export function snoozedWithin(snoozed: readonly Stretch[], from: number, to: number): number {
  let ms = 0;
  for (const s of snoozed) ms += Math.max(0, Math.min(to, s.to ?? to) - Math.max(from, s.from));
  return ms;
}

function merged(stretches: readonly Stretch[]): Stretch[] {
  const out: Stretch[] = [];
  for (const s of [...stretches].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last !== undefined && (last.to === null || s.from <= last.to))
      last.to = last.to === null || s.to === null ? null : Math.max(last.to, s.to);
    else out.push({ ...s });
  }
  return out;
}

/** Every ask a person was put, with when it was raised and settled. */
export function askRecords(input: {
  escalations: readonly Escalation[];
  humanTasks: readonly HumanTask[];
  proposals: readonly Proposal[];
  /** The origin a task was dispatched at, which names an escalation's goal. */
  taskOrigin?: (taskId: string) => string | null;
  /** Each goal's snoozed stretches, by issue number, the cascade from a container included. */
  snoozes?: ReadonlyMap<number, readonly Stretch[]>;
}): AskRecord[] {
  const snoozes = new Map(
    [...(input.snoozes ?? new Map<number, readonly Stretch[]>())].map(([n, s]) => [n, merged(s)]),
  );
  const record = (kind: AskRecord['kind'], title: string, datum: Datum): AskRecord => {
    const goal = issueSubtreeNumber(datum.originRef);
    return {
      kind,
      title,
      openedAt: datum.openedAt,
      settledAt: datum.outcome === 'open' ? null : datum.settledAt,
      open: datum.outcome === 'open',
      agentId: datum.agentId,
      originRef: datum.originRef,
      snoozed: goal === null ? [] : (snoozes.get(goal) ?? []),
    };
  };
  const taskOrigin = input.taskOrigin ?? (() => null);
  return [
    ...input.escalations.map((e) =>
      record('escalation', e.prompt, fromEscalation(e, e.taskId === null ? null : taskOrigin(e.taskId))),
    ),
    ...input.humanTasks.map((t) => record('human-task', t.title, fromHumanTask(t))),
    ...input.proposals
      .filter((p) => p.status !== 'withdrawn' && p.decidedBy !== 'auto_send')
      .map((p) => record('proposal', `${p.kind} ${p.ref}`, fromProposal(p))),
  ];
}

function fromHumanTask(task: HumanTask): Datum {
  return {
    openedAt: task.createdAt,
    settledAt: task.resolvedAt,
    outcome: task.status === 'done' ? 'answered' : task.status === 'declined' ? 'declined' : 'open',
    agentId: task.agentId,
    originRef: task.originRef,
  };
}

function fromProposal(proposal: Proposal): Datum {
  return {
    openedAt: proposal.createdAt,
    settledAt: proposal.decidedAt,
    outcome: proposal.status === 'accepted' ? 'answered' : proposal.status === 'rejected' ? 'declined' : 'open',
    agentId: null,
    originRef: proposal.ref,
  };
}

function fromEscalation(e: Escalation, originRef: string | null): Datum {
  return {
    openedAt: e.createdAt,
    settledAt: e.answeredAt,
    outcome: e.answeredAt !== null ? 'answered' : e.status === 'dismissed' ? 'declined' : 'open',
    agentId: e.agentId,
    originRef,
  };
}
