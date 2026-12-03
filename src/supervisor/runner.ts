import { appendSessionFlags, STREAM_TRANSPORT_ARGS } from '../agents/agentProtocol.js';
import type { ProcessReaper } from '../agents/processTree.js';
import { inheritableEnv } from '../agents/spawnEnv.js';
import {
  parseEventLine,
  rateLimitPark,
  resultUsage,
  type RateLimitPark,
  type Spawner,
  type StreamChild,
  type StreamEvent,
} from '../agents/streamJsonSession.js';
import { MCP_SERVER_ID } from '../mcp/names.js';
import type { SupervisorCredential } from '../mcp/supervisorChannel.js';
import type { AgentUsage } from '../types.js';
import type { SupervisorBrain, TurnInput, TurnOutcome } from './brain.js';
import type { SupervisorCaller } from './tools/context.js';
import { SUPERVISOR_TOOL_NAMES } from './tools.js';

// → docs/spec/02-supervisor.md#the-turn

const TURN_LIMIT_MS = 10 * 60_000;
const EXIT_GRACE_MS = 30_000;
const STDERR_TAIL = 2_000;

export const READING_TOOLS = ['Read', 'Grep', 'Glob', 'Skill'];
export const DISALLOWED_TOOLS = ['Bash', 'Edit', 'Write', 'NotebookEdit'];

interface ChannelPort {
  open(caller: SupervisorCaller): SupervisorCredential;
  release(token: string): void;
}

interface RunnerDeps {
  command: string;
  cwd: string;
  model: string;
  effort: string;
  systemPrompt: () => string;
  channel: ChannelPort;
  spawn: Spawner;
  reap: ProcessReaper;
  turnLimitMs?: number;
  exitGraceMs?: number;
}

function supervisorArgs(deps: RunnerDeps, input: TurnInput, mcpConfigPath: string): string[] {
  const args = [...STREAM_TRANSPORT_ARGS, '--append-system-prompt', deps.systemPrompt()];
  appendSessionFlags(args, { sessionId: input.sessionId, resume: input.resume });
  args.push('--mcp-config', mcpConfigPath, '--strict-mcp-config');
  const allowed = [...SUPERVISOR_TOOL_NAMES.map((name) => `mcp__${MCP_SERVER_ID}__${name}`), ...READING_TOOLS];
  args.push('--allowedTools', allowed.join(','));
  args.push('--disallowedTools', DISALLOWED_TOOLS.join(','));
  args.push('--model', deps.model, '--effort', deps.effort);
  return args;
}

export class ClaudeSupervisorBrain implements SupervisorBrain {
  private readonly live = new Set<StreamChild>();

  constructor(private readonly deps: RunnerDeps) {}

  async runTurn(input: TurnInput): Promise<TurnOutcome> {
    const credential = this.deps.channel.open({ goal: input.goal, wakeId: input.wakeId });
    try {
      if (credential.configPath === null)
        return { kind: 'failed', why: 'the supervisor tool channel is not listening', usage: null };
      return await this.turn(input, supervisorArgs(this.deps, input, credential.configPath));
    } finally {
      this.deps.channel.release(credential.token);
    }
  }

  stop(): void {
    for (const child of this.live) this.terminate(child);
  }

  private turn(input: TurnInput, args: string[]): Promise<TurnOutcome> {
    let child: StreamChild;
    try {
      child = this.deps.spawn(this.deps.command, args, { cwd: this.deps.cwd, env: inheritableEnv() });
    } catch (err) {
      return Promise.resolve({ kind: 'failed', why: `could not launch: ${(err as Error).message}`, usage: null });
    }
    this.live.add(child);
    return runOneTurn(child, input.message, (c) => this.terminate(c), {
      turnLimitMs: this.deps.turnLimitMs ?? TURN_LIMIT_MS,
      exitGraceMs: this.deps.exitGraceMs ?? EXIT_GRACE_MS,
    }).finally(() => this.live.delete(child));
  }

  private terminate(child: StreamChild): void {
    if (child.pid !== undefined) this.deps.reap(child.pid);
    child.kill('SIGTERM');
  }
}

/** One stream-JSON turn on a launched child: the message in, the first `result` out. */
export function runOneTurn(
  child: StreamChild,
  message: string,
  terminate: (child: StreamChild) => void,
  limits: { turnLimitMs: number; exitGraceMs: number },
): Promise<TurnOutcome> {
  return new OneTurn(child, terminate, limits).run(message);
}

class OneTurn {
  private buffer = '';
  private stderr = '';
  private limit: RateLimitPark | null = null;
  private usage: AgentUsage | null = null;
  private ended: TurnOutcome | null = null;
  private settle: (outcome: TurnOutcome) => void = () => {};
  private timers: NodeJS.Timeout[] = [];

  constructor(
    private readonly child: StreamChild,
    private readonly terminate: (child: StreamChild) => void,
    private readonly limits: { turnLimitMs: number; exitGraceMs: number },
  ) {}

  run(message: string): Promise<TurnOutcome> {
    return new Promise<TurnOutcome>((resolve) => {
      this.settle = (outcome) => {
        for (const t of this.timers) clearTimeout(t);
        resolve(outcome);
      };
      this.child.stdout.on('data', (d: Buffer | string) => this.onStdout(d.toString()));
      this.child.stderr?.on('data', (d: Buffer | string) => {
        this.stderr = (this.stderr + d.toString()).slice(-STDERR_TAIL);
      });
      this.onError(this.child, 'the claude process failed');
      this.onError(this.child.stdin, 'could not write to the claude process');
      this.child.on('exit', (code) => this.onExit(code));
      this.arm(this.limits.turnLimitMs, () =>
        this.giveUp(`the turn ran past ${this.limits.turnLimitMs / 60_000} minutes`),
      );
      try {
        this.child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: message } }) + '\n');
      } catch (err) {
        this.giveUp(`could not send the wake message: ${(err as Error).message}`);
      }
    });
  }

  private onError(source: object, what: string): void {
    const emitter = source as { on?: (event: 'error', cb: (err: Error) => void) => void };
    emitter.on?.('error', (err) => this.giveUp(`${what}: ${err.message}`));
  }

  private arm(ms: number, fn: () => void): void {
    this.timers.push(setTimeout(fn, ms));
  }

  private onStdout(chunk: string): void {
    this.buffer += chunk;
    let nl: number;
    while ((nl = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, nl);
      this.buffer = this.buffer.slice(nl + 1);
      if (!line.trim()) continue;
      const ev = parseEventLine(line);
      if (ev?.type === 'rate_limit_event') this.limit = rateLimitPark(ev.rate_limit_info) ?? this.limit;
      else if (ev?.type === 'result') this.onResult(ev);
    }
  }

  private onResult(ev: StreamEvent): void {
    if (this.ended !== null) return;
    this.usage = resultUsage(ev);
    const failed = (ev as { is_error?: unknown }).is_error === true || (ev.subtype ?? 'success') !== 'success';
    this.ended = this.limit
      ? { kind: 'limited', resetsAt: this.limit.resetsAt, usage: this.usage }
      : failed
        ? { kind: 'failed', why: resultText(ev), usage: this.usage }
        : { kind: 'ok', usage: this.usage, text: typeof ev.result === 'string' ? ev.result : '' };
    this.closeInput();
    this.arm(this.limits.exitGraceMs, () => {
      this.terminate(this.child);
      if (this.ended) this.settle(this.ended);
    });
  }

  private onExit(code: number | null): void {
    if (this.ended !== null) {
      this.settle(this.ended);
      return;
    }
    if (this.limit) {
      this.settle({ kind: 'limited', resetsAt: this.limit.resetsAt, usage: this.usage });
      return;
    }
    const said = this.stderr.trim();
    this.settle({
      kind: 'failed',
      why: `the process exited (code ${code ?? 'none'}) before the turn ended${said ? `: ${said}` : ''}`,
      usage: this.usage,
    });
  }

  private giveUp(why: string): void {
    this.closeInput();
    this.terminate(this.child);
    this.settle({ kind: 'failed', why, usage: this.usage });
  }

  private closeInput(): void {
    try {
      this.child.stdin.end();
    } catch {
      // The child has already gone; its exit settles the turn.
    }
  }
}

function resultText(ev: StreamEvent): string {
  const text = typeof ev.result === 'string' ? ev.result.trim() : '';
  const subtype = ev.subtype ?? 'error';
  return text ? `${subtype}: ${text.slice(0, 500)}` : `the turn ended with ${subtype}`;
}
