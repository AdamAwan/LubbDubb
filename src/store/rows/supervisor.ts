import type {
  EvidenceVerdict,
  FeedKind,
  FeedRow,
  GoalEvidence,
  ProofItem,
  ProofPlan,
  ProofPlanStatus,
  ReviewDecision,
  Supervisor,
  SupervisorEvent,
  SupervisorEventKind,
  SupervisorPick,
  SupervisorPickStatus,
  SupervisorStatus,
  SupervisorTimer,
  SupervisorWake,
  SupervisorWakeOutcome,
} from '../../types.js';

// → docs/spec/supervisor.md

export interface SupervisorRow {
  goal: number;
  session_id: string | null;
  status: SupervisorStatus;
  notes: string;
  turns: number;
  session_turns: number;
  failed_wakes: number;
  last_wake_at: string | null;
  watch_started_at: string | null;
  watch_limit_at: string | null;
  watch_extended_at: string | null;
  watch_extension_note: string | null;
  created_at: string;
}

export function supervisorFrom(r: SupervisorRow): Supervisor {
  return {
    goal: r.goal,
    sessionId: r.session_id,
    status: r.status,
    notes: r.notes,
    turns: r.turns,
    sessionTurns: r.session_turns,
    failedWakes: r.failed_wakes,
    lastWakeAt: r.last_wake_at,
    watchStartedAt: r.watch_started_at,
    watchLimitAt: r.watch_limit_at,
    watchExtendedAt: r.watch_extended_at,
    watchExtensionNote: r.watch_extension_note,
    createdAt: r.created_at,
  };
}

export interface EventRow {
  id: number;
  goal: number;
  kind: SupervisorEventKind;
  summary: string;
  payload: string;
  dedupe_key: string | null;
  created_at: string;
  wake_id: string | null;
  delivered_at: string | null;
  held: number;
}

export function eventFrom(r: EventRow): SupervisorEvent {
  return {
    id: r.id,
    goal: r.goal,
    kind: r.kind,
    summary: r.summary,
    payload: JSON.parse(r.payload) as Record<string, unknown>,
    dedupeKey: r.dedupe_key,
    createdAt: r.created_at,
    wakeId: r.wake_id,
    deliveredAt: r.delivered_at,
    held: r.held === 1,
  };
}

export interface PickRow {
  id: number;
  goal: number;
  menu_key: string | null;
  action: string | null;
  note: string | null;
  reason: string;
  status: SupervisorPickStatus;
  detail: string | null;
  created_at: string;
  closed_at: string | null;
  wake_id: string | null;
}

export function pickFrom(r: PickRow): SupervisorPick {
  return {
    id: r.id,
    goal: r.goal,
    key: r.menu_key,
    action: r.action === null ? null : (JSON.parse(r.action) as unknown),
    note: r.note,
    reason: r.reason,
    status: r.status,
    detail: r.detail,
    createdAt: r.created_at,
    closedAt: r.closed_at,
    wakeId: r.wake_id,
  };
}

export interface TimerRow {
  id: number;
  goal: number;
  due_at: string;
  note: string;
  created_at: string;
  fired_at: string | null;
}

export function timerFrom(r: TimerRow): SupervisorTimer {
  return { id: r.id, goal: r.goal, dueAt: r.due_at, note: r.note, createdAt: r.created_at, firedAt: r.fired_at };
}

export interface FeedDbRow {
  id: number;
  at: string;
  goal: number | null;
  wake_id: string | null;
  kind: FeedKind;
  text: string;
}

export function feedFrom(r: FeedDbRow): FeedRow {
  return { id: r.id, at: r.at, goal: r.goal, wakeId: r.wake_id, kind: r.kind, text: r.text };
}

export interface WakeRow {
  wake_id: string;
  goal: number;
  started_at: string;
  ended_at: string | null;
  outcome: SupervisorWakeOutcome | null;
  cost_usd: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  session_id: string | null;
  cache_read_tokens: number | null;
  cache_creation_tokens: number | null;
}

export function wakeFrom(r: WakeRow): SupervisorWake {
  return {
    wakeId: r.wake_id,
    goal: r.goal,
    sessionId: r.session_id,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    outcome: r.outcome,
    costUsd: r.cost_usd,
    inputTokens: r.input_tokens,
    outputTokens: r.output_tokens,
    cacheReadTokens: r.cache_read_tokens,
    cacheCreationTokens: r.cache_creation_tokens,
  };
}

export interface ProofPlanRow {
  goal: number;
  version: number;
  items: string;
  done_when: string;
  cannot_check: string | null;
  status: ProofPlanStatus;
  note: string | null;
  created_at: string;
}

export function proofPlanFrom(r: ProofPlanRow): ProofPlan {
  return {
    goal: r.goal,
    version: r.version,
    items: JSON.parse(r.items) as ProofItem[],
    doneWhen: r.done_when,
    cannotCheck: r.cannot_check,
    status: r.status,
    note: r.note,
    createdAt: r.created_at,
  };
}

export interface EvidenceRow {
  id: number;
  goal: number;
  item: string;
  environment: string | null;
  verdict: EvidenceVerdict;
  seen: number;
  summary: string;
  detail: string;
  capture: string | null;
  by_agent: string | null;
  created_at: string;
}

export function evidenceFrom(r: EvidenceRow): GoalEvidence {
  return {
    id: r.id,
    goal: r.goal,
    item: r.item,
    environment: r.environment,
    verdict: r.verdict,
    seen: r.seen,
    summary: r.summary,
    detail: r.detail,
    capture: r.capture,
    byAgent: r.by_agent,
    createdAt: r.created_at,
  };
}

/** The rows in which a supervisor speaks for itself: what the cockpit shows as its last word. */
export const LAST_WORD_KINDS: readonly FeedKind[] = ['action', 'asked', 'decided', 'refused', 'error'];
export const LAST_WORD_SQL = LAST_WORD_KINDS.map((k) => `'${k}'`).join(', ');

export const RESERVED_ROWS_SQL = `goal IS NULL AND wake_id IN (SELECT wake_id FROM supervisor_wakes WHERE goal = ?)`;

export interface ReviewDecisionRow {
  id: number;
  goal: number;
  decisions: string;
  covers: string;
  reason: string;
  decided_at: string;
}

export function reviewDecisionFrom(row: ReviewDecisionRow): ReviewDecision {
  return {
    id: row.id,
    goal: row.goal,
    decisions: row.decisions,
    covers: JSON.parse(row.covers) as string[],
    reason: row.reason,
    decidedAt: row.decided_at,
  };
}
