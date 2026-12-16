import type { Escalation, HumanTask, HumanTaskKind, Proposal, ProposalKind } from '../types.js';
import { issueSubtreeNumber } from '../issueOrigins.js';
import { supervisorMark } from '../escalation/context.js';
import { adviceTaken } from './advice.js';

// → docs/spec/insights.md#vitals, docs/spec/insights.md#are-your-asks-worth-your-time

interface Datum {
  openedAt: string;
  settledAt: string | null;
  outcome: 'answered' | 'declined' | 'open';
  agentId: string | null;
  originRef: string | null;
  sort: AskSort;
  took: boolean | null;
  recommended: boolean | null;
  words: number;
}

/** What kind of ask it was, as a key and the words the page draws for it. */
interface AskSort {
  key: string;
  label: string;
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
  /** When the operator had its goal snoozed, merged and in order; that time is not a wait. → docs/spec/snooze.md */
  snoozed?: Stretch[];
  /** Its kind, finer than `kind`: a supervisor card, a close-out, a plan. */
  sort?: AskSort;
  /** Settled as it suggested (true) or otherwise (false); null where it suggested nothing or is open. */
  took?: boolean | null;
  /** For a supervisor card: whether it recommended an answer. Null for any other ask. */
  recommended?: boolean | null;
  /** How many words the person had to read to answer it. */
  words?: number;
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
      sort: datum.sort,
      took: datum.took,
      recommended: datum.recommended,
      words: datum.words,
    };
  };
  const taskOrigin = input.taskOrigin ?? (() => null);
  return [
    ...input.escalations.map((e) =>
      record(
        'escalation',
        e.prompt,
        fromEscalation(e, (e.taskId === null ? null : taskOrigin(e.taskId)) ?? e.context.originRef ?? null),
      ),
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
    sort: { key: `task:${task.kind}`, label: TASK_LABEL[task.kind] },
    took: null,
    recommended: null,
    words: wordCount(task.title, task.detail, task.situation),
  };
}

function fromProposal(proposal: Proposal): Datum {
  return {
    openedAt: proposal.createdAt,
    settledAt: proposal.decidedAt,
    outcome: proposal.status === 'accepted' ? 'answered' : proposal.status === 'rejected' ? 'declined' : 'open',
    agentId: null,
    originRef: proposal.ref,
    sort: { key: `proposal:${proposal.kind}`, label: PROPOSAL_LABEL[proposal.kind] },
    took: proposal.status === 'accepted' ? true : proposal.status === 'rejected' ? false : null,
    recommended: null,
    words: wordCount(proposal.note),
  };
}

function fromEscalation(e: Escalation, originRef: string | null): Datum {
  return {
    openedAt: e.createdAt,
    settledAt: e.answeredAt,
    outcome: e.answeredAt !== null ? 'answered' : e.status === 'dismissed' ? 'declined' : 'open',
    agentId: e.agentId,
    originRef,
    sort: escalationSort(e),
    took: adviceTaken(e)?.taken ?? null,
    recommended: supervisorMark(e.context)?.kind === 'card' ? typeof e.context.recommend === 'string' : null,
    words: wordCount(e.prompt, e.context.situation, e.context.expected),
  };
}

const TASK_LABEL: Record<HumanTaskKind, string> = {
  ask: 'A step for you',
  close_out: 'Close-out',
  burn: 'Spend warning',
  validate: 'Validation',
  supply: 'Work running low',
  watch: 'Watch to set up',
  watch_reading: 'Watch reading',
  unwatched: 'Release unwatched',
  outcome: 'Outcome',
};

const PROPOSAL_LABEL: Record<ProposalKind, string> = {
  reply_draft: 'Reply draft',
  merge: 'Merge',
  plan: 'Plan approval',
  shortfall: 'Shortfall',
  plan_amendment: 'Plan change',
  validation_plan: 'Validation plan',
};

const MARK_LABEL: Record<string, string> = {
  card: 'Supervisor card',
  story_change: 'Story change',
  doc_change: 'Document change',
  proof_plan: 'Proof plan',
};

function escalationSort(e: Escalation): AskSort {
  const mark = supervisorMark(e.context);
  if (mark !== null) {
    const label = MARK_LABEL[mark.kind];
    return label === undefined
      ? { key: 'escalation:supervisor', label: 'Other supervisor ask' }
      : { key: `escalation:${mark.kind}`, label };
  }
  if (e.context.permission !== undefined) return { key: 'escalation:permission', label: 'Permission' };
  if (e.context.blocked !== undefined) return { key: 'escalation:blocked', label: 'Blocked goal' };
  if (e.type === 'review_reply') return { key: 'escalation:review_reply', label: 'Review reply' };
  if (e.type === 'approve_change') return { key: 'escalation:approve_change', label: 'Change to approve' };
  return { key: 'escalation:question', label: 'Agent question' };
}

function wordCount(...parts: (string | null | undefined)[]): number {
  return parts.reduce((n, p) => n + (p?.split(/\s+/).filter(Boolean).length ?? 0), 0);
}
