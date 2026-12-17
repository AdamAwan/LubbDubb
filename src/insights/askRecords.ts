import type { Escalation, HumanTask, Proposal } from '../types.js';
import { issueSubtreeNumber } from '../issueOrigins.js';
import { supervisorMark } from '../escalation/context.js';
import { kindOf, PROPOSAL_KIND, TASK_KIND } from '../asks/inboxAsks.js';
import { CARDS } from '../asks/cards/index.js';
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
  /** What a let-go switch settled, by its pass's `ref`: nothing was asked. */
  passed?: ReadonlySet<string>;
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
  const proposalOf = new Map(input.proposals.flatMap((p) => (p.escalationId === null ? [] : [[p.escalationId, p]])));
  const escalationIds = new Set(input.escalations.map((e) => e.id));
  return [
    ...input.escalations.map((e) => {
      const taskOriginRef = e.taskId === null ? null : taskOrigin(e.taskId);
      const originRef = taskOriginRef ?? e.context.originRef ?? null;
      return record('escalation', e.prompt, fromEscalation(e, originRef, proposalOf.get(e.id)));
    }),
    ...input.humanTasks
      .filter((t) => input.passed?.has(`human_task:${t.id}:${t.resolvedAt ?? t.updatedAt}`) !== true)
      .map((t) => record('human-task', t.title, fromHumanTask(t))),
    ...input.proposals
      .filter((p) => p.status !== 'withdrawn' && p.decidedBy !== 'auto_send' && p.decidedBy !== 'autonomy')
      .filter((p) => p.escalationId === null || !escalationIds.has(p.escalationId))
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
    sort: cardSort(TASK_KIND[task.kind]),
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
    sort: cardSort(PROPOSAL_KIND[proposal.kind]),
    took: proposalTaken(proposal),
    recommended: null,
    words: 0,
  };
}

function fromEscalation(e: Escalation, originRef: string | null, proposal: Proposal | undefined): Datum {
  const mark = supervisorMark(e.context);
  return {
    openedAt: e.createdAt,
    settledAt: e.answeredAt,
    outcome: e.answeredAt !== null ? 'answered' : e.status === 'dismissed' ? 'declined' : 'open',
    agentId: e.agentId,
    originRef,
    sort: mark === null ? cardSort(kindOf(e, proposal, originRef)) : markSort(mark.kind),
    took: proposal === undefined ? (adviceTaken(e)?.taken ?? null) : proposalTaken(proposal),
    recommended: mark?.kind === 'card' ? typeof e.context.recommend === 'string' : null,
    words: wordCount(e.prompt, e.context.situation, e.context.expected),
  };
}

function proposalTaken(proposal: Proposal): boolean | null {
  return proposal.status === 'accepted' ? true : proposal.status === 'rejected' ? false : null;
}

/** The kind Needs you files it under, by that card's label. */
function cardSort(kind: keyof typeof CARDS): AskSort {
  return { key: kind, label: CARDS[kind].label };
}

const MARK_LABEL: Record<string, string> = {
  card: 'Supervisor card',
  story_change: 'Story change',
  doc_change: 'Document change',
  proof_plan: 'Proof plan',
};

/** A supervisor's card, split by what it puts: Needs you draws them all as questions. */
function markSort(mark: string): AskSort {
  const label = MARK_LABEL[mark];
  return label === undefined
    ? { key: 'supervisor', label: 'Other supervisor ask' }
    : { key: `supervisor:${mark}`, label };
}

/** Whether a key names a kind of ask this build sorts asks into: the pool's word for one. */
export function isAskSortKey(key: string): boolean {
  return askSortLabel(key) !== null;
}

export function askSortLabel(key: string): string | null {
  if (key === 'other') return 'Other';
  if (key === 'supervisor') return 'Other supervisor ask';
  if (key.startsWith('supervisor:')) return MARK_LABEL[key.slice('supervisor:'.length)] ?? null;
  return Object.hasOwn(CARDS, key) ? CARDS[key as keyof typeof CARDS].label : null;
}

function wordCount(...parts: (string | null | undefined)[]): number {
  return parts.reduce((n, p) => n + (p?.split(/\s+/).filter(Boolean).length ?? 0), 0);
}
