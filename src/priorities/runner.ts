import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { STREAM_TRANSPORT_ARGS } from '../agents/agentProtocol.js';
import type { ProcessReaper } from '../agents/processTree.js';
import { inheritableEnv } from '../agents/spawnEnv.js';
import type { Spawner, StreamChild } from '../agents/streamJsonSession.js';
import type { TurnOutcome } from '../supervisor/brain.js';
import { DISALLOWED_TOOLS, READING_TOOLS, runOneTurn } from '../supervisor/runner.js';
import type { PrioritiesBrain, RankInput } from './brain.js';

// → docs/spec/14-priorities.md#the-turn

const TURN_LIMIT_MS = 10 * 60_000;
const EXIT_GRACE_MS = 30_000;

interface PrioritiesRunnerDeps {
  command: string;
  cwd: string;
  model: string;
  effort: string;
  mcpConfig: string;
  systemPrompt: () => string;
  spawn: Spawner;
  reap: ProcessReaper;
}

export function mcpServersIn(path: string): string[] {
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as { mcpServers?: unknown };
  const servers = parsed.mcpServers;
  if (typeof servers !== 'object' || servers === null || Array.isArray(servers))
    throw new Error(`${path} has no "mcpServers" object`);
  return Object.keys(servers);
}

export function prioritiesArgs(deps: Omit<PrioritiesRunnerDeps, 'spawn' | 'reap'>): string[] {
  const args = [...STREAM_TRANSPORT_ARGS, '--append-system-prompt', deps.systemPrompt()];
  const allowed = [...READING_TOOLS];
  if (deps.mcpConfig !== '') {
    const path = isAbsolute(deps.mcpConfig) ? deps.mcpConfig : join(deps.cwd, deps.mcpConfig);
    allowed.push(...mcpServersIn(path).map((name) => `mcp__${name}`));
    args.push('--mcp-config', path);
  }
  args.push('--strict-mcp-config');
  args.push('--allowedTools', allowed.join(','));
  args.push('--disallowedTools', DISALLOWED_TOOLS.join(','));
  args.push('--model', deps.model, '--effort', deps.effort);
  return args;
}

export class ClaudePrioritiesBrain implements PrioritiesBrain {
  private readonly live = new Set<StreamChild>();

  constructor(private readonly deps: PrioritiesRunnerDeps) {}

  async rank(input: RankInput): Promise<TurnOutcome> {
    let child: StreamChild;
    try {
      child = this.deps.spawn(this.deps.command, prioritiesArgs(this.deps), {
        cwd: this.deps.cwd,
        env: inheritableEnv(),
      });
    } catch (err) {
      return { kind: 'failed', why: `could not launch: ${(err as Error).message}`, usage: null };
    }
    this.live.add(child);
    return runOneTurn(child, input.message, (c) => this.terminate(c), {
      turnLimitMs: TURN_LIMIT_MS,
      exitGraceMs: EXIT_GRACE_MS,
    }).finally(() => this.live.delete(child));
  }

  stop(): void {
    for (const child of this.live) this.terminate(child);
  }

  private terminate(child: StreamChild): void {
    if (child.pid !== undefined) this.deps.reap(child.pid);
    child.kill('SIGTERM');
  }
}
