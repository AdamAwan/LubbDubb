// → docs/spec/insights.md#agent-time

export interface AgentSpan {
  agentId: string;
  startedAt: string;
  endedAt: string | null;
}

export type SendBackKind = 'review_changes' | 'verdict' | 'proof_plan' | 'validation' | 'reopened' | 'spot_check';

export interface SendBack {
  id: number;
  goal: number;
  at: string;
  kind: SendBackKind;
  ref: string;
  detail: string | null;
}

export type SendBackInput = Omit<SendBack, 'at' | 'id'> & { at?: string };
