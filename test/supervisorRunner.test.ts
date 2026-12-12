import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { Spawner, StreamChild } from '../src/agents/streamJsonSession.js';
import { ClaudeSupervisorBrain } from '../src/supervisor/runner.js';
import { eventsInBrief, renderWakeMessage } from '../src/supervisor/wakeMessage.js';
import type { GoalBrief } from '../src/supervisor/goalBrief.js';
import type { SupervisorEvent } from '../src/types.js';

class FakeChild extends EventEmitter implements StreamChild {
  pid = 4242;
  writes: string[] = [];
  ended = false;
  killed: (NodeJS.Signals | number | undefined)[] = [];
  private out = new EventEmitter();
  stdout = { on: (ev: string, cb: (d: string) => void) => this.out.on(ev, cb) } as unknown as NodeJS.ReadableStream;
  stderr = null;
  stdin = {
    write: (d: string) => this.writes.push(d),
    end: () => {
      this.ended = true;
    },
  } as unknown as NodeJS.WritableStream;

  line(obj: unknown): void {
    this.out.emit('data', JSON.stringify(obj) + '\n');
  }
  exit(code: number): void {
    this.emit('exit', code);
  }
  override on(event: 'exit', cb: (code: number | null) => void): this {
    return super.on(event, cb);
  }
  kill(signal?: NodeJS.Signals | number): void {
    this.killed.push(signal);
  }
}

function harness() {
  const children: { child: FakeChild; args: string[]; cwd: string }[] = [];
  const released: string[] = [];
  const reaped: number[] = [];
  const spawn: Spawner = (_command, args, opts) => {
    const child = new FakeChild();
    children.push({ child, args, cwd: opts.cwd });
    return child;
  };
  const brain = new ClaudeSupervisorBrain({
    command: 'claude',
    cwd: '/repo',
    model: 'sonnet',
    effort: 'medium',
    systemPrompt: () => 'You are the supervisor.',
    channel: {
      open: (caller) => ({ token: `tok-${caller.goal}`, configPath: `/tmp/tok-${caller.goal}.json`, why: null }),
      release: (token) => released.push(token),
    },
    spawn,
    reap: (pid) => reaped.push(pid),
    turnLimitMs: 200,
    exitGraceMs: 50,
  });
  return { brain, children, released, reaped };
}

const input = (resume: boolean) => ({
  goal: 7,
  wakeId: 'w1',
  message: '# Wake: #7',
  sessionId: '11111111-2222-4333-8444-555555555555',
  resume,
  tools: [],
});

function flag(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
}

test('a first turn starts its session, the first result ends the turn, and stdin is closed', async () => {
  const { brain, children, released } = harness();
  const turn = brain.runTurn(input(false));
  const { child, args, cwd } = children[0]!;

  assert.deepEqual(args.slice(0, 6), [
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
  ]);
  assert.equal(flag(args, '--session-id'), input(false).sessionId);
  assert.equal(args.includes('--resume'), false);
  assert.equal(flag(args, '--append-system-prompt'), 'You are the supervisor.');
  assert.equal(flag(args, '--mcp-config'), '/tmp/tok-7.json');
  const allowed = flag(args, '--allowedTools')!.split(',');
  assert.ok(allowed.includes('mcp__lubbdubb__hold') && allowed.includes('mcp__lubbdubb__goal_read'));
  assert.ok(['Read', 'Grep', 'Glob', 'Skill'].every((t) => allowed.includes(t)));
  assert.ok(!allowed.includes('Bash'));
  assert.deepEqual(flag(args, '--disallowedTools')!.split(','), ['Bash', 'Edit', 'Write', 'NotebookEdit']);
  assert.equal(flag(args, '--model'), 'sonnet');
  assert.equal(flag(args, '--effort'), 'medium');
  assert.equal(cwd, '/repo');
  assert.deepEqual(JSON.parse(child.writes[0]!), { type: 'user', message: { role: 'user', content: '# Wake: #7' } });

  child.line({ type: 'assistant', message: { content: [{ type: 'text', text: 'holding' }] } });
  child.line({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.03, num_turns: 2 });
  assert.equal(child.ended, true, 'the result closes stdin');
  child.exit(0);

  const outcome = await turn;
  assert.equal(outcome.kind, 'ok');
  assert.equal(outcome.usage?.costUsd, 0.03);
  assert.deepEqual(released, ['tok-7'], 'the channel token is released when the turn ends');
});

test('a later turn resumes the session and never also names it new', async () => {
  const { brain, children } = harness();
  const turn = brain.runTurn(input(true));
  const { child, args } = children[0]!;
  assert.equal(flag(args, '--resume'), input(true).sessionId);
  assert.equal(args.includes('--session-id'), false);
  child.line({ type: 'result', subtype: 'success', is_error: false });
  child.exit(0);
  assert.equal((await turn).kind, 'ok');
});

test('a rejected rate limit makes the turn limited, with its reset', async () => {
  const { brain, children } = harness();
  const turn = brain.runTurn(input(true));
  const { child } = children[0]!;
  child.line({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1_900_000_000 } });
  child.line({ type: 'result', subtype: 'success', is_error: true, result: 'usage limit' });
  child.exit(0);
  const outcome = await turn;
  assert.equal(outcome.kind, 'limited');
  assert.equal(outcome.kind === 'limited' && outcome.resetsAt, new Date(1_900_000_000_000).toISOString());
});

test('an error result fails the turn, and an exit with no result fails it too', async () => {
  const a = harness();
  const errored = a.brain.runTurn(input(true));
  a.children[0]!.child.line({ type: 'result', subtype: 'error_during_execution', is_error: true });
  a.children[0]!.child.exit(1);
  const outcome = await errored;
  assert.equal(outcome.kind, 'failed');

  const b = harness();
  const died = b.brain.runTurn(input(true));
  b.children[0]!.child.exit(1);
  const gone = await died;
  assert.equal(gone.kind, 'failed');
  assert.match(gone.kind === 'failed' ? gone.why : '', /before the turn ended/);
});

test('a turn past its time limit is reaped before its child is signalled', async () => {
  const { brain, children, reaped } = harness();
  const outcome = await brain.runTurn(input(true));
  const { child } = children[0]!;
  assert.equal(outcome.kind, 'failed');
  assert.deepEqual(reaped, [4242]);
  assert.deepEqual(child.killed, ['SIGTERM']);
  assert.equal(child.ended, true);
});

test('a result with no exit is reaped after the grace, and the turn still ends as it said', async () => {
  const { brain, children, reaped } = harness();
  const turn = brain.runTurn(input(true));
  children[0]!.child.line({ type: 'result', subtype: 'success', is_error: false });
  assert.equal((await turn).kind, 'ok');
  assert.deepEqual(reaped, [4242]);
});

const event = (id: number, kind: SupervisorEvent['kind'], summary: string, payload = {}): SupervisorEvent => ({
  id,
  goal: 7,
  kind,
  summary,
  payload,
  dedupeKey: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  wakeId: 'w1',
  deliveredAt: null,
  held: false,
});

const BRIEF: GoalBrief = {
  title: 'Exports open in Excel',
  state: 'open',
  labels: [],
  body: 'The account export should keep its columns.',
  plan: null,
  pullRequests: [{ number: 41, state: 'merged', ci: 'passing', title: 'Keep columns' }],
  workers: [],
  asks: [],
  proofPlan: null,
  evidence: 0,
  watch: null,
};

test('the wake message carries the goal, the events, the menu, picks, cards, timers and notes, in that order', () => {
  const message = renderWakeMessage({
    goal: 7,
    brief: BRIEF,
    events: [event(1, 'goal_opened', 'Watching #7', { issue: 7 }), event(2, 'world', 'PR #41 merged')],
    menu: [
      { key: 'dispatch:issue:7:plan', rule: 'issue-plan', type: 'dispatch_agent', summary: 'Plan #7' },
      {
        key: 'dispatch:issue:7:part',
        rule: 'plan-part',
        type: 'dispatch_agent',
        summary: 'Part one (held: unapproved)',
        held: 'unapproved',
      },
    ],
    picks: [
      {
        id: 3,
        goal: 7,
        key: 'k1',
        action: null,
        note: null,
        reason: 'the plan first',
        status: 'pending',
        detail: null,
        createdAt: '',
        closedAt: null,
        wakeId: null,
      },
    ],
    cards: [{ id: 'esc_1', prompt: 'Should an empty export be empty?' }],
    timers: [
      {
        id: 1,
        goal: 7,
        dueAt: '2026-12-02T09:00:00.000Z',
        note: 'read the export errors',
        createdAt: '',
        firedAt: null,
      },
    ],
    notes: 'Plan proposed; waiting on approval.',
    renewed: false,
  });
  const order = [
    '#7 "Exports open in Excel" — open',
    'Pull requests: #41 merged, CI passing',
    '[goal_opened] Watching #7',
    '[world] PR #41 merged',
    '`dispatch:issue:7:plan` — Plan #7',
    "`dispatch:issue:7:part` — Part one — held: it waits on the operator's approval of the plan",
    'Pick 3: `k1`',
    'Card esc_1',
    'Due 2026-12-02T09:00',
    'Plan proposed',
  ];
  const at = order.map((s) => message.indexOf(s));
  assert.ok(
    at.every((i) => i >= 0),
    `every section is present: ${JSON.stringify(at)}`,
  );
  assert.deepEqual(
    [...at].sort((x, y) => x - y),
    at,
  );
  assert.doesNotMatch(message, /resuming from notes/);
  assert.doesNotMatch(message, /"issue":7/, 'what the summary already says is not repeated as payload');
  assert.match(
    renderWakeMessage({
      goal: 7,
      brief: BRIEF,
      events: [],
      menu: [],
      picks: [],
      cards: [],
      timers: [],
      notes: '',
      renewed: true,
    }),
    /resuming from notes[\s\S]*Nothing is offered[\s\S]*\(none yet\)/,
  );
});

test('a resumed wake keeps the goal summary and drops the notes and the feature ticket the session already holds', () => {
  const base = {
    goal: 7,
    brief: BRIEF,
    menu: [],
    picks: [],
    cards: [],
    timers: [],
    notes: 'zqx-my-notes',
    renewed: false,
    feature: { feature: 9, ticket: { title: 'Exports', body: 'zqx-feature-body' }, notes: 'zqx-feature-notes' },
  };
  const first = renderWakeMessage({ ...base, events: [] });
  assert.match(first, /zqx-my-notes/);
  assert.match(first, /zqx-feature-body[\s\S]*zqx-feature-notes/);

  const resumed = renderWakeMessage({ ...base, events: [], resumed: true });
  assert.match(resumed, /## The goal\n\n- #7 /);
  assert.doesNotMatch(resumed, /zqx-my-notes|zqx-feature-body|zqx-feature-notes/);
  assert.match(resumed, /## Your feature: #9 "Exports"/);

  const changed = renderWakeMessage({
    ...base,
    events: [event(1, 'feature_note', 'feature #9 changed')],
    resumed: true,
  });
  assert.match(changed, /zqx-feature-body[\s\S]*zqx-feature-notes/);
  assert.doesNotMatch(changed, /zqx-my-notes/);

  assert.match(renderWakeMessage({ ...base, events: [], resumed: true, renewed: true }), /zqx-my-notes/);
});

test('the woke row names each event in a few words', () => {
  assert.equal(
    eventsInBrief([event(1, 'world', 'PR #41 merged'), event(2, 'timer', 'look again')]),
    'world: PR #41 merged; timer: look again',
  );
  assert.ok(eventsInBrief([event(1, 'world', 'x'.repeat(200))]).length <= 80);
});
