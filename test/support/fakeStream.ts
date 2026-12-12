import { EventEmitter } from 'node:events';
import { DONE_SENTINEL, extractWaitingReason } from '../../src/agents/sentinels.js';
import type { Spawner, StreamChild } from '../../src/agents/streamJsonSession.js';

export class FakeStreamChild extends EventEmitter implements StreamChild {
  /** Each line written to stdin, as written. */
  readonly lines: string[] = [];
  /** The text of each user message written to stdin, in order; the task prompt is the first. */
  readonly writes: string[] = [];
  killed = false;
  stdinEnded = false;
  exitCode: number | null = null;
  private readonly out = new EventEmitter();
  readonly stdout = {
    on: (ev: string, cb: (d: string) => void) => this.out.on(ev, cb),
  } as unknown as NodeJS.ReadableStream;
  readonly stderr = null;
  readonly stdin = {
    write: (d: string) => this.takeIn(d),
    end: () => {
      this.stdinEnded = true;
    },
  } as unknown as NodeJS.WritableStream;

  constructor(
    readonly pid: number,
    readonly command: string,
    readonly args: string[],
    readonly opts: { cwd: string; env: NodeJS.ProcessEnv },
  ) {
    super();
  }

  override on(event: 'exit', cb: (code: number | null) => void): this {
    return super.on(event, cb);
  }

  /** Writes one raw stream-JSON event to stdout. */
  line(event: object): void {
    this.out.emit('data', JSON.stringify(event) + '\n');
  }

  say(text: string): void {
    this.line({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
  }

  toolUse(name: string, input: Record<string, unknown> = {}): void {
    this.line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: `tu-${name}`, name, input }] } });
  }

  result(fields: Record<string, unknown> = {}): void {
    this.line({ type: 'result', subtype: 'success', ...fields });
  }

  rateLimit(info: Record<string, unknown>): void {
    this.line({ type: 'rate_limit_event', rate_limit_info: info });
  }

  /** The text as one assistant message; a done or waiting marker in it ends the turn, as a real worker's does. */
  print(text: string): void {
    this.say(text);
    if (text.includes(DONE_SENTINEL) || extractWaitingReason(text) !== null) this.result();
  }

  /** Ends the run as a worker does: the done marker in its final message, then a clean exit. */
  finish(text = ''): void {
    this.say(text ? `${text} ${DONE_SENTINEL}` : DONE_SENTINEL);
    this.result();
    this.exit(0);
  }

  /** Ends the turn asking a person, through the waiting marker. */
  wait(reason: string): void {
    this.say(`@@LUBBDUBB_WAITING:${reason}@@`);
    this.result();
  }

  exit(code: number): void {
    if (this.exitCode !== null) return;
    this.exitCode = code;
    this.emit('exit', code);
  }

  kill(): void {
    this.killed = true;
    this.exit(143);
  }

  private takeIn(data: string): boolean {
    for (const line of data.split('\n')) {
      if (!line.trim()) continue;
      this.lines.push(line);
      const parsed = JSON.parse(line) as { type?: string; message?: { content?: unknown } };
      if (parsed.type === 'user' && typeof parsed.message?.content === 'string')
        this.writes.push(parsed.message.content);
    }
    return true;
  }
}

/** The worker transport every test runs on: records each launch and never starts a process. */
export class FakeStreamSpawner {
  readonly spawned: FakeStreamChild[] = [];
  private nextPid = 4000;

  readonly spawn: Spawner = (command, args, opts) => {
    const child = new FakeStreamChild(this.nextPid++, command, args, opts);
    this.spawned.push(child);
    return child;
  };

  last(): FakeStreamChild {
    const child = this.spawned.at(-1);
    if (!child) throw new Error('nothing spawned yet');
    return child;
  }
}
