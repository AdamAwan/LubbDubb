import { toolNamesFor } from './tools.js';
import { appendSessionFlags, modelArgs, STREAM_TRANSPORT_ARGS } from '../agents/agentProtocol.js';
import type { ProcessReaper } from '../agents/processTree.js';
import type { Spawner } from '../agents/streamJsonSession.js';
import { DISALLOWED_TOOLS, HeadlessTurns, READING_TOOLS, type TurnOutcome } from '../agents/headlessTurn.js';
import { MCP_SERVER_ID } from '../mcp/names.js';
import { mcpServersIn, type ProjectSources } from '../sources/sources.js';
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
  /** The project's sources a supervisor's turn may read; none where left out. → docs/spec/22-feature-supervisor.md#sources */
  sources?: (goal: number) => ProjectSources | null;
  channel: ChannelPort;
  spawn: Spawner;
  reap: ProcessReaper;
  turnLimitMs?: number;
  exitGraceMs?: number;
}

function supervisorArgs(
  deps: RunnerDeps,
  input: TurnInput,
  mcpConfigPath: string,
  sources: ProjectSources | null,
): string[] {
  const args = [...STREAM_TRANSPORT_ARGS, '--append-system-prompt', deps.systemPrompt(input.goal)];
  appendSessionFlags(args, { sessionId: input.sessionId, resume: input.resume });
  args.push('--mcp-config', mcpConfigPath, ...(sources ? [sources.configPath] : []), '--strict-mcp-config');
  if (sources) args.push('--permission-mode', 'dontAsk');
  const allowed = [
    ...(deps.toolNames ?? toolNamesFor)(input.goal).map((name) => `mcp__${MCP_SERVER_ID}__${name}`),
    ...READING_TOOLS,
    ...(sources?.tools ?? []),
  ];
  args.push('--allowedTools', allowed.join(','));
  args.push('--disallowedTools', DISALLOWED_TOOLS.join(','));
  args.push(...modelArgs(deps.model, deps.effort));
  return args;
}

/** Why the project's MCP config cannot be loaded beside the channel, or null where it can. */
function sourcesRefusal(sources: ProjectSources): string | null {
  let servers: string[];
  try {
    servers = mcpServersIn(sources.configPath);
  } catch (err) {
    return `could not read sources.mcpConfig: ${(err as Error).message}`;
  }
  if (servers.includes(MCP_SERVER_ID))
    return `sources.mcpConfig declares a server named "${MCP_SERVER_ID}", which is LubbDubb's own channel`;
  return null;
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
      const sources = this.deps.sources?.(input.goal) ?? null;
      const refusal = sources === null ? null : sourcesRefusal(sources);
      if (refusal !== null) return { kind: 'failed', why: refusal, usage: null };
      const args = supervisorArgs(this.deps, input, credential.configPath, sources);
      return await this.turns.run(args, input.message);
    } finally {
      this.deps.channel.release(credential.token);
    }
  }

  stop(): void {
    this.turns.stop();
  }
}
