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
  | 'watch_limit';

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
}

export interface SupervisorTimer {
  id: number;
  goal: number;
  dueAt: string;
  note: string;
  createdAt: string;
  firedAt: string | null;
}

export interface ProofItem {
  id: string;
  kind: 'test' | 'watch';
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
}
