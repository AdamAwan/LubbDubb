import type { ProcessReaper } from './processTree.js';
import { inheritableEnv } from './spawnEnv.js';
import {
  parseEventLine,
  rateLimitPark,
  resultUsage,
  type RateLimitPark,
  type Spawner,
  type StreamChild,
  type StreamEvent,
} from './streamJsonSession.js';
import type { AgentUsage } from '../types.js';

// → docs/spec/supervisor.md#the-turn, docs/spec/priorities.md#the-turn

const TURN_LIMIT_MS = 10 * 60_000;
const EXIT_GRACE_MS = 30_000;
const STDERR_TAIL = 2_000;

export const READING_TOOLS = ['Read', 'Grep', 'Glob', 'Skill'];
export const DISALLOWED_TOOLS = ['Bash', 'Edit', 'Write', 'NotebookEdit'];

export type TurnOutcome =
  | { kind: 'ok'; usage: AgentUsage | null; text?: string }
  | { kind: 'failed'; why: string; usage: AgentUsage | null; unlaunched?: true }
  | { kind: 'limited'; resetsAt: string | null; usage: AgentUsage | null }
  | { kind: 'unauthenticated'; why: string; usage: AgentUsage | null };

// → docs/spec/supervisor.md#a-login-that-has-expired
const LOGIN_REFUSED =
  /failed to authenticate|authentication_error|oauth token has expired|claude auth login|run \/login/i;
const LOGIN_REFUSED_STDERR = /claude auth login|run \/login/i;

export interface HeadlessTurnDeps {
  command: string;
  cwd: string;
  spawn: Spawner;
  reap: ProcessReaper;
  turnLimitMs?: number;
  exitGraceMs?: number;
}

/** Launches one headless `claude` turn per call, and reaps every one still running on stop. */
export class HeadlessTurns {
  private readonly live = new Set<StreamChild>();

  constructor(private readonly deps: HeadlessTurnDeps) {}

  run(args: string[], message: string, needs: readonly string[] = []): Promise<TurnOutcome> {
    let child: StreamChild;
    try {
      child = this.deps.spawn(this.deps.command, args, { cwd: this.deps.cwd, env: inheritableEnv() });
    } catch (err) {
      return Promise.resolve({
        kind: 'failed',
        why: `could not launch: ${(err as Error).message}`,
        usage: null,
        unlaunched: true,
      });
    }
    this.live.add(child);
    return new OneTurn(child, (c) => this.terminate(c), {
      turnLimitMs: this.deps.turnLimitMs ?? TURN_LIMIT_MS,
      exitGraceMs: this.deps.exitGraceMs ?? EXIT_GRACE_MS,
      needs,
    })
      .run(message)
      .finally(() => this.live.delete(child));
  }

  stop(): void {
    for (const child of this.live) this.terminate(child);
  }

  private terminate(child: StreamChild): void {
    if (child.pid !== undefined) this.deps.reap(child.pid);
    child.kill('SIGTERM');
  }
}

class OneTurn {
  private buffer = '';
  private stderr = '';
  private limit: RateLimitPark | null = null;
  private usage: AgentUsage | null = null;
  private ended: TurnOutcome | null = null;
  private settle: (outcome: TurnOutcome) => void = () => {};
  private timers: NodeJS.Timeout[] = [];
  private readonly present = new Set<unknown>();

  constructor(
    private readonly child: StreamChild,
    private readonly terminate: (child: StreamChild) => void,
    private readonly limits: { turnLimitMs: number; exitGraceMs: number; needs: readonly string[] },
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
      if (ev?.type === 'system' && ev.subtype === 'init') this.listTools(ev);
      else if (ev?.type === 'assistant') this.noteToolUse(ev);
      else if (ev?.type === 'rate_limit_event') this.limit = rateLimitPark(ev.rate_limit_info) ?? this.limit;
      else if (ev?.type === 'result') this.onResult(ev);
    }
  }

  private listTools(ev: StreamEvent): void {
    const raw = (ev as { tools?: unknown }).tools;
    for (const tool of Array.isArray(raw) ? raw : []) this.present.add(tool);
  }

  private noteToolUse(ev: StreamEvent): void {
    const content = (ev as { message?: { content?: unknown } }).message?.content;
    for (const block of Array.isArray(content) ? content : [])
      if ((block as { type?: unknown }).type === 'tool_use') this.present.add((block as { name?: unknown }).name);
  }

  private onResult(ev: StreamEvent): void {
    if (this.ended !== null) return;
    this.usage = resultUsage(ev);
    const isError = (ev as { is_error?: unknown }).is_error === true;
    const missing = this.limits.needs.filter((t) => !this.present.has(t));
    const failed = isError || (ev.subtype ?? 'success') !== 'success';
    const why = failed ? resultText(ev, isError) : `the turn does not have ${missing.join(', ')}`;
    this.ended = this.limit
      ? { kind: 'limited', resetsAt: this.limit.resetsAt, usage: this.usage }
      : !failed && missing.length === 0
        ? { kind: 'ok', usage: this.usage, text: typeof ev.result === 'string' ? ev.result : '' }
        : LOGIN_REFUSED.test(why)
          ? { kind: 'unauthenticated', why, usage: this.usage }
          : { kind: 'failed', why, usage: this.usage };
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
    const why = `the process exited (code ${code ?? 'none'}) before the turn ended${said ? `: ${said}` : ''}`;
    this.settle({ kind: LOGIN_REFUSED_STDERR.test(said) ? 'unauthenticated' : 'failed', why, usage: this.usage });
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

function resultText(ev: StreamEvent, isError: boolean): string {
  const text = typeof ev.result === 'string' ? ev.result.trim().slice(0, 500) : '';
  const subtype = ev.subtype ?? 'error';
  if (!text) return `the turn ended with ${subtype}`;
  return isError && subtype === 'success' ? text : `${subtype}: ${text}`;
}
