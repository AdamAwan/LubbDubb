import type { EscalationType, EscalationContext, GoalBlock } from './asks.js';
// → docs/spec/supervisor.md, docs/spec/moves.md, docs/spec/post-merge.md, docs/spec/feed.md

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
  /** When the operator last moved the limit, and the note they gave. → docs/spec/post-merge.md#extending-the-maximum-watch */
  watchExtendedAt: string | null;
  watchExtensionNote: string | null;
  createdAt: string;
}

/** A feature's or module's claim for its work, read by the ranking. → docs/spec/priorities.md#the-owners-case */
export interface OwnerCase {
  owner: number;
  text: string;
  writtenAt: string;
}

export type SupervisorWakeOutcome = 'ok' | 'failed' | 'unlaunched' | 'unauthenticated' | 'limited';

/** One wake: when it ran, in which session, how it ended and what it cost. → docs/spec/supervisor.md#the-turn */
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
  | 'watch_extended'
  | 'worker_waiting'
  | 'app_error'
  | 'fleet_stall'
  | 'fleet_note'
  | 'feature_note'
  | 'feature_answered'
  | 'goal_joined'
  | 'goal_question'
  | 'inbox_shared'
  | 'feature_joined'
  | 'feature_question'
  | 'feature_changed'
  | 'module_note'
  | 'module_answered'
  | 'pr_merged'
  | 'source_changed'
  | 'read_matched'
  | 'read_failing'
  | 'read_ended'
  | 'question_answered'
  | 'count_tripped'
  | 'check_ended'
  | 'notes_corrected'
  | 'doc_change_asked'
  | 'plan_proposed'
  | 'plan_stale'
  | 'goal_built'
  | 'review_departure'
  | 'goal_decision'
  | 'local_queue';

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
  /** Held for the next wake without causing one. → docs/spec/supervisor.md#events */
  held: boolean;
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
  /** A `local` item's pull request, by branch, for a goal with more than one. → docs/spec/local-queue.md#the-entry */
  branch?: string;
}

export type ProofPlanStatus = 'proposed' | 'accepted' | 'sent_back';

export interface ProofPlan {
  goal: number;
  version: number;
  items: ProofItem[];
  doneWhen: string;
  /** What the plan cannot check, said when the project supplies no proof plan skill (`supervisor.proofPlanSkill`). */
  cannotCheck: string | null;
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
  /** The dispatch origin, where the move is a queued candidate. */
  origin?: string;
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

/** One entry of a supervisor's saved conversation. → docs/spec/feed.md#the-transcript */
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
 * → docs/spec/shelving.md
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

/** `passed_up`: its feature supervisor put it to its module supervisor, where it now waits. */
export type FeatureQuestionStatus = 'open' | 'answered' | 'forwarded' | 'passed_up' | 'withdrawn';

/** What an agent asked, or concluded blocked on, as its card would carry it. → docs/spec/guidance.md#an-agents-question */
export type WorkerAsk =
  | { kind: 'ask'; agentId: string; taskId: string; type: EscalationType; context: EscalationContext }
  | { kind: 'block'; taskId: string; block: GoalBlock };

/** A goal supervisor's question, put to its feature supervisor before the operator. → docs/spec/feature-supervisor.md#questions */
export interface FeatureQuestion {
  id: number;
  feature: number;
  goal: number;
  prompt: string;
  options: string[] | null;
  recommend: string | null;
  /** Why the asker recommends `recommend`, for the operator. → docs/spec/reaching-the-operator.md#a-card */
  recommendWhy: string | null;
  reason: string;
  /** What the issue is and what the operator must do, as the asker said. → docs/spec/needs-you.md#what-an-author-must-say */
  situation: string | null;
  expected: string | null;
  /** The goal said only the operator can settle it: its feature passes it on and never answers it. → docs/spec/feature-supervisor.md#questions */
  operatorOnly: boolean;
  status: FeatureQuestionStatus;
  answer: string | null;
  escalationId: string | null;
  createdAt: string;
  settledAt: string | null;
  /** Set where an agent asked it and not the goal's supervisor. `feature` is the goal itself where it has no feature. */
  worker: WorkerAsk | null;
}

/** A module a project's extension named; its supervisor's key is `-id`. → docs/spec/module-supervisor.md#one-more-supervisor */
export interface SupervisedModule {
  id: number;
  name: string;
  /** The module's document, relative to the repository root. */
  doc: string;
  createdAt: string;
}

export type ModuleQuestionStatus = 'open' | 'answered' | 'forwarded' | 'withdrawn';

/**
 * What a feature supervisor tells a goal's planner. `due`: asked of it. `waiting`: it asked something first.
 * `passed`: planning went ahead without one. → docs/spec/feature-supervisor.md#the-brief
 */
export interface FeatureBrief {
  goal: number;
  feature: number;
  status: 'due' | 'waiting' | 'given' | 'passed';
  brief: string | null;
  /** The card, or the question to its module, it waits on: `card:<id>` or `question:<id>`. */
  waitsOn: string | null;
  at: string;
}

/**
 * A question put to a module supervisor by a feature's: a goal's it could not answer (`goal` set), or
 * its own (`goal` null). → docs/spec/module-supervisor.md#questions
 */
export interface ModuleQuestion {
  id: number;
  module: number;
  feature: number;
  goal: number | null;
  prompt: string;
  options: string[] | null;
  recommend: string | null;
  /** Why the asker recommends `recommend`, for the operator. → docs/spec/reaching-the-operator.md#a-card */
  recommendWhy: string | null;
  reason: string;
  /** What the feature supervisor added when it passed the question up. */
  note: string | null;
  /** What the issue is and what the operator must do, as the asker said. → docs/spec/needs-you.md#what-an-author-must-say */
  situation: string | null;
  expected: string | null;
  status: ModuleQuestionStatus;
  answer: string | null;
  escalationId: string | null;
  createdAt: string;
  settledAt: string | null;
  /** The gap the feature labelled it with when it passed it up. → docs/spec/insights.md#labels */
  gap: { label: string; line: string; source: string | null } | null;
  /** The goal's `FeatureQuestion` it was passed up from; null for a feature's own. */
  fromQuestion: number | null;
  /** One of the goal's agents asked it and waits, or concluded the goal blocked. → docs/spec/guidance.md#an-agents-question */
  fromWorker?: boolean;
}
