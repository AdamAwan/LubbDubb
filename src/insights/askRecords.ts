import type { Escalation, HumanTask, Proposal } from '../types.js';

// → docs/spec/25-insights.md#vitals

interface Datum {
  openedAt: string;
  settledAt: string | null;
  outcome: 'answered' | 'declined' | 'open';
  agentId: string | null;
}

export interface AskRecord {
  kind: 'escalation' | 'human-task' | 'proposal';
  title: string;
  openedAt: string;
  settledAt: string | null;
  open: boolean;
  /** The worker parked on it, where one was. */
  agentId: string | null;
}

/** Every ask a person was put, with when it was raised and settled. */
export function askRecords(input: {
  escalations: readonly Escalation[];
  humanTasks: readonly HumanTask[];
  proposals: readonly Proposal[];
}): AskRecord[] {
  const record = (kind: AskRecord['kind'], title: string, datum: Datum): AskRecord => ({
    kind,
    title,
    openedAt: datum.openedAt,
    settledAt: datum.outcome === 'open' ? null : datum.settledAt,
    open: datum.outcome === 'open',
    agentId: datum.agentId,
  });
  return [
    ...input.escalations.map((e) => record('escalation', e.prompt, fromEscalation(e))),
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
  };
}

function fromProposal(proposal: Proposal): Datum {
  return {
    openedAt: proposal.createdAt,
    settledAt: proposal.decidedAt,
    outcome: proposal.status === 'accepted' ? 'answered' : proposal.status === 'rejected' ? 'declined' : 'open',
    agentId: null,
  };
}

function fromEscalation(e: Escalation): Datum {
  return {
    openedAt: e.createdAt,
    settledAt: e.answeredAt,
    outcome: e.answeredAt !== null ? 'answered' : e.status === 'dismissed' ? 'declined' : 'open',
    agentId: e.agentId,
  };
}
