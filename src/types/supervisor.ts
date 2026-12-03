// → docs/spec/02-supervisor.md, docs/spec/03-moves.md, docs/spec/04-post-merge.md, docs/spec/06-feed.md

export type SupervisorStatus = 'idle' | 'waking' | 'retired';

export interface Supervisor {
  goal: number;
  sessionId: string | null;
  status: SupervisorStatus;
  notes: string;
  turns: number;
  sessionTurns: number;
  failedWakes: number;
  lastWakeAt: string | null;
  watchStartedAt: string | null;
  watchLimitAt: string | null;
  createdAt: string;
}

export type SupervisorWakeOutcome = 'ok' | 'failed' | 'limited';

/** One wake: when it ran, in which session, how it ended and what it cost. → docs/spec/02-supervisor.md#the-turn */
export interface SupervisorWake {
  wakeId: string;
  goal: number;
  sessionId: string | null;
  startedAt: string;
  endedAt: string | null;
  outcome: SupervisorWakeOutcome | null;
  costUsd: number | null;
  /** Every input token the turn read, cached or not. */
  inputTokens: number | null;
  outputTokens: number | null;
  /** Of `inputTokens`, those read from the prompt cache. */
  cacheReadTokens: number | null;
  /** Of `inputTokens`, those written to the prompt cache. */
  cacheCreationTokens: number | null;
}

/** One saved conversation of a goal's supervisor, from the wakes it ran. */
export interface SupervisorSession {
  sessionId: string;
  wakes: number;
  firstAt: string;
  lastAt: string;
}

export type SupervisorEventKind =
  | 'goal_opened'
  | 'menu_changed'
  | 'world'
  | 'agent_finished'
  | 'move_outcome'
  | 'operator_answered'
  | 'arrived'
  | 'evidence'
  | 'timer'
  | 'watch_limit'
  | 'worker_waiting'
  | 'app_error'
  | 'fleet_stall'
  | 'fleet_note'
  | 'feature_note'
  | 'feature_answered'
  | 'goal_joined'
  | 'goal_question'
  | 'inbox_shared';

export interface SupervisorEvent {
  id: number;
  goal: number;
  kind: SupervisorEventKind;
  summary: string;
  payload: Record<string, unknown>;
  dedupeKey: string | null;
  createdAt: string;
  wakeId: string | null;
  deliveredAt: string | null;
}

export type FeedKind = 'woke' | 'read' | 'action' | 'asked' | 'decided' | 'refused' | 'error' | 'slept';

export interface FeedRow {
  id: number;
  at: string;
  goal: number | null;
  wakeId: string | null;
  kind: FeedKind;
  text: string;
}

export type SupervisorPickStatus = 'pending' | 'executed' | 'dropped';

export interface SupervisorPick {
  id: number;
  goal: number;
  key: string | null;
  action: unknown;
  note: string | null;
  reason: string;
  status: SupervisorPickStatus;
  detail: string | null;
  createdAt: string;
  closedAt: string | null;
  /** The wake that picked it, where it was recorded. */
  wakeId: string | null;
}

export interface SupervisorTimer {
  id: number;
  goal: number;
  dueAt: string;
  note: string;
  createdAt: string;
  firedAt: string | null;
}

export type ProofLooksFor = 'harm' | 'effect' | 'usage';

export interface ProofItem {
  id: string;
  kind: 'local' | 'test' | 'watch';
  /** Absent on plans written before it existed, and read as `harm`. */
  looksFor?: ProofLooksFor;
  what: string;
  how: string;
  passWhen: string;
  seenWhen?: string;
  environment?: string;
}

export type ProofPlanStatus = 'proposed' | 'accepted' | 'sent_back';

export interface ProofPlan {
  goal: number;
  version: number;
  items: ProofItem[];
  doneWhen: string;
  status: ProofPlanStatus;
  note: string | null;
  createdAt: string;
}

export type EvidenceVerdict = 'pass' | 'fail' | 'unknown';

export interface GoalEvidence {
  id: number;
  goal: number;
  item: string;
  environment: string | null;
  verdict: EvidenceVerdict;
  seen: number;
  summary: string;
  detail: string;
  capture: string | null;
  byAgent: string | null;
  createdAt: string;
}

export interface MenuItem {
  key: string;
  rule: string;
  type: string;
  summary: string;
  /** Why the rule queued it rather than letting it run now, where it did. */
  held?: string;
}

export interface OfferedMove extends MenuItem {
  goal: number;
  /** When the item was first offered in this run of the harness, or null where it is not known. */
  since: string | null;
}

/** Tokens one model call read and wrote, as Claude Code saved them. */
export interface TranscriptUsage {
  /** Every input token the call read: fresh, read from the cache and written to it. */
  input: number;
  cacheRead: number;
  cacheCreation: number;
  output: number;
}

export type TranscriptRole = 'wake' | 'assistant' | 'thinking' | 'tool_call' | 'tool_result' | 'compaction';

/** One entry of a supervisor's saved conversation. → docs/spec/06-feed.md#the-transcript */
export interface TranscriptEntry {
  at: string | null;
  role: TranscriptRole;
  text: string;
  /** The tool's name, on a `tool_call`. */
  tool?: string;
  /** The text was cut to fit. */
  truncated?: true;
  /** On the first entry of a model call: what that call read and wrote. */
  usage?: TranscriptUsage;
}

export type ShelfStatus = 'shelved' | 'answered' | 'resumed' | 'dropped';

/**
 * A worker its supervisor stopped while it waited on the operator, so its slot could go to other work.
 * Holds the origin, the branch and the worktree until it is resumed or dropped.
 * → docs/spec/15-shelving.md
 */
export interface Shelf {
  id: string;
  goal: number;
  originRef: string;
  branch: string | null;
  cwd: string;
  agentId: string;
  taskId: string;
  sessionId: string | null;
  question: string;
  escalationId: string | null;
  reason: string;
  status: ShelfStatus;
  answer: string | null;
  resumedTaskId: string | null;
  shelvedAt: string;
  answeredAt: string | null;
  settledAt: string | null;
}

export type FeatureQuestionStatus = 'open' | 'answered' | 'forwarded';

/** A goal supervisor's question, put to its feature supervisor before the operator. → docs/spec/22-feature-supervisor.md#questions */
export interface FeatureQuestion {
  id: number;
  feature: number;
  goal: number;
  prompt: string;
  options: string[] | null;
  recommend: string | null;
  reason: string;
  status: FeatureQuestionStatus;
  answer: string | null;
  escalationId: string | null;
  createdAt: string;
  settledAt: string | null;
}
