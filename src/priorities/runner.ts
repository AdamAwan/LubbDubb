import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { STREAM_TRANSPORT_ARGS } from '../agents/agentProtocol.js';
import { DISALLOWED_TOOLS, HeadlessTurns, READING_TOOLS, type TurnOutcome } from '../agents/headlessTurn.js';
import type { ProcessReaper } from '../agents/processTree.js';
import type { Spawner } from '../agents/streamJsonSession.js';
import type { PrioritiesBrain, RankInput } from './brain.js';
import type { PrioritiesPolicy } from './policy.js';

// → docs/spec/14-priorities.md#the-turn

interface ArgsDeps {
  cwd: string;
  policy: () => Pick<PrioritiesPolicy, 'model' | 'effort' | 'mcpConfig'>;
  systemPrompt: () => string;
}

function mcpServersIn(path: string): string[] {
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as { mcpServers?: unknown };
  const servers = parsed.mcpServers;
  if (typeof servers !== 'object' || servers === null || Array.isArray(servers))
    throw new Error(`${path} has no "mcpServers" object`);
  return Object.keys(servers);
}

export function prioritiesArgs(deps: ArgsDeps): string[] {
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
  args.push('--model', model, '--effort', effort);
  return args;
}

export class ClaudePrioritiesBrain implements PrioritiesBrain {
  private readonly turns: HeadlessTurns;

  constructor(private readonly deps: ArgsDeps & { command: string; spawn: Spawner; reap: ProcessReaper }) {
    this.turns = new HeadlessTurns(deps);
  }

  async rank(input: RankInput): Promise<TurnOutcome> {
    let args: string[];
    try {
      args = prioritiesArgs(this.deps);
    } catch (err) {
      return { kind: 'failed', why: `could not read priorities.mcpConfig: ${(err as Error).message}`, usage: null };
    }
    return this.turns.run(args, input.message);
  }

  stop(): void {
    this.turns.stop();
  }
}
