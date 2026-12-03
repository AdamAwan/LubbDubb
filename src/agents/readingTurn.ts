import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { modelArgs, STREAM_TRANSPORT_ARGS } from './agentProtocol.js';
import { DISALLOWED_TOOLS, HeadlessTurns, READING_TOOLS, type TurnOutcome } from './headlessTurn.js';
import type { ProcessReaper } from './processTree.js';
import type { Spawner } from './streamJsonSession.js';

// → docs/spec/14-priorities.md#the-turn, docs/spec/17-standup.md#the-turn

interface ArgsDeps {
  cwd: string;
  policy: () => { model: string; effort: string; mcpConfig: string };
  systemPrompt: () => string;
}

function mcpServersIn(path: string): string[] {
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as { mcpServers?: unknown };
  const servers = parsed.mcpServers;
  if (typeof servers !== 'object' || servers === null || Array.isArray(servers))
    throw new Error(`${path} has no "mcpServers" object`);
  return Object.keys(servers);
}

/** A fleet-wide turn that may only read, plus the MCP servers of the one file the operator named. */
export function readingTurnArgs(deps: ArgsDeps): string[] {
  const { model, effort, mcpConfig } = deps.policy();
  const args = [...STREAM_TRANSPORT_ARGS, '--append-system-prompt', deps.systemPrompt()];
  const allowed = [...READING_TOOLS];
  if (mcpConfig !== '') {
    const path = isAbsolute(mcpConfig) ? mcpConfig : join(deps.cwd, mcpConfig);
    allowed.push(...mcpServersIn(path).map((name) => `mcp__${name}`));
    args.push('--mcp-config', path);
  }
  args.push('--strict-mcp-config');
  args.push('--allowedTools', allowed.join(','));
  args.push('--disallowedTools', DISALLOWED_TOOLS.join(','));
  args.push(...modelArgs(model, effort));
  return args;
}

export interface ReadingTurnDeps extends ArgsDeps {
  /** The config block the policy comes from, named when its MCP config cannot be read. */
  block: string;
  command: string;
  spawn: Spawner;
  reap: ProcessReaper;
}

export class ReadingTurnBrain {
  private readonly turns: HeadlessTurns;

  constructor(private readonly deps: ReadingTurnDeps) {
    this.turns = new HeadlessTurns(deps);
  }

  protected async turn(message: string): Promise<TurnOutcome> {
    let args: string[];
    try {
      args = readingTurnArgs(this.deps);
    } catch (err) {
      return {
        kind: 'failed',
        why: `could not read ${this.deps.block}.mcpConfig: ${(err as Error).message}`,
        usage: null,
      };
    }
    return this.turns.run(args, message);
  }

  stop(): void {
    this.turns.stop();
  }
}
