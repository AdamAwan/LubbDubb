import { toolNamesFor } from './tools.js';
import { appendSessionFlags, modelArgs, STREAM_TRANSPORT_ARGS } from '../agents/agentProtocol.js';
import type { ProcessReaper } from '../agents/processTree.js';
import type { Spawner } from '../agents/streamJsonSession.js';
import { DISALLOWED_TOOLS, HeadlessTurns, READING_TOOLS, type TurnOutcome } from '../agents/headlessTurn.js';
import { MCP_SERVER_ID } from '../mcp/names.js';
import type { SupervisorCredential } from '../mcp/supervisorChannel.js';
import type { SupervisorBrain, TurnInput } from './brain.js';
import type { SupervisorCaller } from './tools/context.js';

// → docs/spec/02-supervisor.md#the-turn

interface ChannelPort {
  open(caller: SupervisorCaller): SupervisorCredential;
  release(token: string): void;
}

interface RunnerDeps {
  command: string;
  cwd: string;
  model: string;
  effort: string;
  /** The prompt for a goal's supervisor, or for the fleet's. */
  systemPrompt: (goal: number) => string;
  /** The tool names a supervisor's turn is allowed; a goal's or the fleet's where left out. */
  toolNames?: (goal: number) => readonly string[];
  channel: ChannelPort;
  spawn: Spawner;
  reap: ProcessReaper;
  turnLimitMs?: number;
  exitGraceMs?: number;
}

function supervisorArgs(deps: RunnerDeps, input: TurnInput, mcpConfigPath: string): string[] {
  const args = [...STREAM_TRANSPORT_ARGS, '--append-system-prompt', deps.systemPrompt(input.goal)];
  appendSessionFlags(args, { sessionId: input.sessionId, resume: input.resume });
  args.push('--mcp-config', mcpConfigPath, '--strict-mcp-config');
  const allowed = [
    ...(deps.toolNames ?? toolNamesFor)(input.goal).map((name) => `mcp__${MCP_SERVER_ID}__${name}`),
    ...READING_TOOLS,
  ];
  args.push('--allowedTools', allowed.join(','));
  args.push('--disallowedTools', DISALLOWED_TOOLS.join(','));
  args.push(...modelArgs(deps.model, deps.effort));
  return args;
}

export class ClaudeSupervisorBrain implements SupervisorBrain {
  private readonly turns: HeadlessTurns;

  constructor(private readonly deps: RunnerDeps) {
    this.turns = new HeadlessTurns(deps);
  }

  async runTurn(input: TurnInput): Promise<TurnOutcome> {
    const credential = this.deps.channel.open({ goal: input.goal, wakeId: input.wakeId });
    try {
      if (credential.configPath === null)
        return { kind: 'failed', why: 'the supervisor tool channel is not listening', usage: null };
      return await this.turns.run(supervisorArgs(this.deps, input, credential.configPath), input.message);
    } finally {
      this.deps.channel.release(credential.token);
    }
  }

  stop(): void {
    this.turns.stop();
  }
}
