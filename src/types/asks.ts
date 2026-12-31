import type { PrApproval } from './world.js';

export type HumanTaskStatus = 'open' | 'done' | 'declined';

export type HumanTaskKind =
  | 'ask'
  | 'close_out'
  | 'burn'
  | 'validate'
  | 'supply'
  | 'watch'
  | 'watch_reading'
  | 'unwatched'
  | 'outcome'
  | 'spot_check';

export interface HumanTask {
  id: string;
  title: string;
  detail: string | null;
  /** Why only a person can do it, as its author said. → docs/spec/needs-you.md#one-card */
  whyYou: string | null;
  /** What waits on it being done, as its author said; null where nothing does. */
  blocking: string | null;
  /** What the issue is, as its author said. → docs/spec/needs-you.md#what-an-author-must-say */
  situation?: string | null;
  originRef: string | null;
  partId: string | null;
  kind: HumanTaskKind;
  agentId: string | null;
  taskId: string | null;
  status: HumanTaskStatus;
  resolution: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  dismissedAt: string | null;
}

export type HumanTaskInput = Pick<HumanTask, 'title' | 'detail'> &
  Partial<Pick<HumanTask, 'whyYou' | 'blocking' | 'situation'>>;

export type EscalationType = 'approve_change' | 'answer_question' | 'resolve_ambiguity' | 'review_reply';

export interface AgentAsk {
  question: string;
  kind?: string;
  options?: string[];
  detail?: string;
  questions?: AgentAskQuestion[];
  /** Why a person has to decide it. → docs/spec/needs-you.md#one-card */
  whyYou?: string;
  /** What else waits on the answer, beyond the asking agent itself. */
  blocking?: string;
  /** What the issue is. → docs/spec/needs-you.md#what-an-author-must-say */
  situation?: string;
  /** What the person is expected to do. */
  expected?: string;
}

export interface AgentAskQuestion {
  question: string;
  detail?: string;
  options?: string[];
}

type EscalationStatus = 'open' | 'answered' | 'dismissed';

export interface EscalationContext {
  taskTitle?: string;
  originRef?: string | null;
  recentOutput?: string;
  questions?: AgentAskQuestion[];
  prNumber?: number;
  /** The checks a pull request ask is about. → docs/spec/pull-requests.md#an-ask-about-a-problem-that-has-gone */
  ciChecks?: string[];
  commentId?: string | null;
  draft?: string;
  method?: string;
  prTitle?: string;
  approvals?: PrApproval[];
  autoMergeFailed?: boolean;
  planId?: string;
  issueNumber?: number;
  permission?: PermissionRequest;
  blocked?: GoalBlock;
  /** The author's own frame for the card. → docs/spec/needs-you.md#one-card */
  whyYou?: string;
  blocking?: string;
  situation?: string;
  expected?: string;
  /** The answer the author recommends, and why. → docs/spec/reaching-the-operator.md#a-card */
  recommend?: string;
  recommendWhy?: string;
  [key: string]: unknown;
}

/**
 * A goal an agent concluded `blocked`: parked for the operator, who releases it.
 * Carried on the escalation that asks them, which is the block's only record.
 * → docs/spec/issue-pickup.md#blocked-parks-the-goal-for-you
 */
export interface GoalBlock {
  originRef: string;
  reason: string;
  note: string;
  agentId: string;
  /** A supervisor has it, not the operator. → docs/spec/guidance.md#a-block */
  withSupervisor?: boolean;
}

interface PermissionRequest {
  toolName: string;
  summary: string;
}

export interface EscalationSpan {
  createdAt: string;
  answeredAt: string | null;
  originRef: string | null;
  prNumber: number | null;
  open: boolean;
}

export interface Escalation {
  id: string;
  type: EscalationType;
  status: EscalationStatus;
  prompt: string;
  context: EscalationContext;
  agentId: string | null;
  taskId: string | null;
  response: string | null;
  createdAt: string;
  answeredAt: string | null;
}
