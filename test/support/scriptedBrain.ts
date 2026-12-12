import { handleRequest, type ToolCallResult } from '../../src/mcp/protocol.js';
import type { SupervisorBrain, TurnInput, TurnOutcome } from '../../src/supervisor/brain.js';

export type ToolCaller = (name: string, args?: Record<string, unknown>) => Promise<ToolCallResult>;

type Script = (input: TurnInput, call: ToolCaller) => Promise<TurnOutcome | void> | TurnOutcome | void;

/** A `SupervisorBrain` that runs a test's script against the tools built for the wake, and spawns nothing. */
export class ScriptedBrain implements SupervisorBrain {
  readonly turns: TurnInput[] = [];

  constructor(private script: Script = () => {}) {}

  set(script: Script): void {
    this.script = script;
  }

  async runTurn(input: TurnInput): Promise<TurnOutcome> {
    this.turns.push(input);
    const call: ToolCaller = async (name, args = {}) => {
      const answer = await handleRequest(
        { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
        input.tools,
      );
      return answer?.result as ToolCallResult;
    };
    return (await this.script(input, call)) ?? { kind: 'ok', usage: null };
  }
}
