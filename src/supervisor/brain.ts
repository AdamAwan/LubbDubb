import type { McpTool } from '../mcp/protocol.js';
import type { AgentUsage } from '../types.js';

// → docs/spec/02-supervisor.md#the-turn

export interface TurnInput {
  goal: number;
  wakeId: string;
  message: string;
  sessionId: string;
  resume: boolean;
  tools: McpTool[];
}

export type TurnOutcome =
  | { kind: 'ok'; usage: AgentUsage | null; text?: string }
  | { kind: 'failed'; why: string; usage: AgentUsage | null }
  | { kind: 'limited'; resetsAt: string | null; usage: AgentUsage | null };

export interface SupervisorBrain {
  runTurn(input: TurnInput): Promise<TurnOutcome>;
  stop?(): void;
}
