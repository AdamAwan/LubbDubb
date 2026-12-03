import type { McpTool } from '../mcp/protocol.js';
import type { TurnOutcome } from '../agents/headlessTurn.js';

export type { TurnOutcome };

// → docs/spec/02-supervisor.md#the-turn

export interface TurnInput {
  goal: number;
  wakeId: string;
  message: string;
  sessionId: string;
  resume: boolean;
  tools: McpTool[];
}

export interface SupervisorBrain {
  runTurn(input: TurnInput): Promise<TurnOutcome>;
  stop?(): void;
}
