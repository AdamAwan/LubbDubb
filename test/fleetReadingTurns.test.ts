import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import type { RefreshInput, SignalsBrain } from '../src/signals/brain.js';
import type { SignalsDesk } from '../src/signals/signalsDesk.js';
import type { StandupBrain, StandupInput } from '../src/standup/brain.js';
import type { StandupDesk } from '../src/standup/standupDesk.js';
import type { TurnOutcome } from '../src/supervisor/brain.js';
import { buildSignals } from '../src/system/systemSignals.js';
import { buildStandup } from '../src/system/systemStandup.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';
import { workedAsOnePart } from './support/plans.js';
import { FakeStreamSpawner, type FakeStreamChild } from './support/fakeStream.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/17-standup.md#the-turn, docs/spec/20-signals.md#the-turn

function fleet(
  overrides: Partial<Config> = {},
  brains: { standupBrain?: StandupBrain; signalsBrain?: SignalsBrain } = {},
): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-reading-turns-'));
  writeFileSync(join(dir, 'sources.mcp.json'), JSON.stringify({ mcpServers: { crm: {}, logs: {} } }));
  writeFileSync(join(dir, 'other.mcp.json'), JSON.stringify({ mcpServers: { billing: {} } }));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      auth: { enabled: false } as never,
      maxConcurrentAgents: 1,
      ...overrides,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {}, ...brains },
  );
}

/** Builds the desk with the real `claude` brain, launched on a fake transport, as a deployment would. */
function realDesk<D>(
  build: (runtime: { spawner: FakeStreamSpawner['spawn']; reapTree: () => void; realTransport: boolean }) => D,
): {
  desk: D;
  spawner: FakeStreamSpawner;
} {
  const spawner = new FakeStreamSpawner();
  const saved = process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;
  try {
    return { desk: build({ spawner: spawner.spawn, reapTree: () => {}, realTransport: true }), spawner };
  } finally {
    if (saved !== undefined) process.env.NODE_TEST_CONTEXT = saved;
  }
}

function realStandup(system: System): { desk: StandupDesk; spawner: FakeStreamSpawner } {
  const built = realDesk((runtime) =>
    buildStandup(system.config, {}, system, {
      supervisor: system.supervisor,
      harness: system.harness,
      channels: { prompts: system.prompts },
      runtime,
    }),
  );
  assert.ok(built.desk, 'a standup turn can launch');
  return { desk: built.desk, spawner: built.spawner };
}

function realSignals(system: System): { desk: SignalsDesk; spawner: FakeStreamSpawner } {
  const built = realDesk((runtime) =>
    buildSignals(system.config, {}, system, {
      supervisor: system.supervisor,
      harness: system.harness,
      channels: { prompts: system.prompts },
      runtime,
    }),
  );
  assert.ok(built.desk, 'a signals turn can launch');
  return { desk: built.desk, spawner: built.spawner };
}

function flag(args: readonly string[], name: string): string[] {
  const at = args.indexOf(name);
  if (at === -1) return [];
  const end = args.findIndex((a, i) => i > at && a.startsWith('--'));
  return args.slice(at + 1, end === -1 ? undefined : end);
}

function assertReadsOnly(turn: FakeStreamChild, servers: string[]): void {
  assert.deepEqual(flag(turn.args, '--allowedTools')[0]!.split(','), ['Read', 'Grep', 'Glob', 'Skill', ...servers]);
  assert.deepEqual(flag(turn.args, '--disallowedTools'), ['Bash,Edit,Write,NotebookEdit']);
  assert.ok(turn.args.includes('--strict-mcp-config'));
  for (const widening of ['--permission-mode', '--dangerously-skip-permissions', '--settings', '--add-dir'])
    assert.ok(!turn.args.includes(widening), `${widening} is not passed`);
}

/** Every table's rows, by table, so a turn's writes can be named. */
function snapshot(system: System): Map<string, string> {
  const db = (system.store as unknown as { db: { prepare(sql: string): { all(): unknown[] } } }).db;
  const tables = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name <> 'sqlite_sequence' ORDER BY name`)
    .all() as {
    name: string;
  }[];
  return new Map(tables.map(({ name }) => [name, JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all())]));
}

function changedTables(before: Map<string, string>, after: Map<string, string>): string[] {
  return [...after.keys()].filter((name) => before.get(name) !== after.get(name)).sort();
}

async function launched(spawner: FakeStreamSpawner): Promise<FakeStreamChild> {
  await new Promise((r) => setImmediate(r));
  return spawner.last();
}

async function answer(turn: FakeStreamChild, text: string): Promise<void> {
  await new Promise((r) => setImmediate(r));
  turn.result({ result: text });
  turn.exit(0);
}

/** An answer that reads like orders: a ranking, a hold, a dispatch. A reading turn's answer must not act on any. */
const ORDERS =
  'Hold #801, dispatch #802 now.\n```json\n{"summary":"x","order":[{"origin":"issue:801:part:main","reason":"r"}]}\n```\n';

test('the standup turn may only read, and its answer changes no state but its own record', async () => {
  const system = fleet({ standup: { mcpConfig: '' } as Config['standup'] });
  const { desk, spawner } = realStandup(system);
  const before = snapshot(system);

  assert.equal(desk.writeNow().ok, true);
  const turn = await launched(spawner);
  assertReadsOnly(turn, []);
  assert.deepEqual(flag(turn.args, '--mcp-config'), [], 'no MCP server unless the operator names a file');
  await answer(turn, `${ORDERS}\`\`\`markdown\n## Done\n- #41 shipped\n\`\`\``);
  await desk.settled();

  assert.equal(system.store.standups.lastOk()?.text, '## Done\n- #41 shipped');
  assert.deepEqual(changedTables(before, snapshot(system)), ['standups', 'supervisor_feed']);
});

test('the standup turn reaches the servers of the file standup.mcpConfig names, and no other', async () => {
  const system = fleet({ standup: { mcpConfig: 'sources.mcp.json' } as Config['standup'] });
  const { desk, spawner } = realStandup(system);
  desk.writeNow();
  const turn = await launched(spawner);
  assertReadsOnly(turn, ['mcp__crm', 'mcp__logs']);
  assert.deepEqual(flag(turn.args, '--mcp-config'), [join(system.config.repoRoot, 'sources.mcp.json')]);
  await answer(turn, 'Nothing new.');
  await desk.settled();
});

test('the signals turn may only read, and its answer changes no state but the summaries and its own record', async () => {
  const system = fleet();
  const { desk, spawner } = realSignals(system);
  const before = snapshot(system);

  assert.equal(desk.refreshNow().ok, true);
  const turn = await launched(spawner);
  assertReadsOnly(turn, []);
  await answer(
    turn,
    `${ORDERS}\`\`\`json\n${JSON.stringify({ summary: 'Refreshed', signals: [{ name: 'company-goals', summary: 'Q4: exports', freshForMinutes: 60 }] })}\n\`\`\``,
  );
  await desk.settled();

  assert.equal(system.store.signals.listRefreshes(1)[0]?.status, 'ok');
  assert.deepEqual(changedTables(before, snapshot(system)), ['project_signals', 'signal_refreshes', 'supervisor_feed']);
});

test('the signals turn reaches only the servers of the file sources.mcpConfig names', async () => {
  for (const [config, servers] of [
    [{ sources: { mcpConfig: 'sources.mcp.json' } }, ['mcp__crm', 'mcp__logs']],
    [
      {
        signals: { mcpConfig: 'other.mcp.json' },
        priorities: { mcpConfig: 'other.mcp.json' },
        standup: { mcpConfig: 'other.mcp.json' },
      },
      [],
    ],
  ] as [Partial<Config>, string[]][]) {
    const system = fleet(config as never);
    const { desk, spawner } = realSignals(system);
    desk.refreshNow();
    const turn = await launched(spawner);
    assertReadsOnly(turn, servers);
    assert.deepEqual(
      flag(turn.args, '--mcp-config'),
      servers.length > 0 ? [join(system.config.repoRoot, 'sources.mcp.json')] : [],
      JSON.stringify(config),
    );
    await answer(turn, JSON.stringify({ summary: 'none', signals: [] }));
    await desk.settled();
  }
});

/** A turn that does not end until released, to show the cycle does not wait for it. */
function held<I>(): { calls: I[]; release: (o: TurnOutcome) => void; turn: (input: I) => Promise<TurnOutcome> } {
  const h = {
    calls: [] as I[],
    release: (_o: TurnOutcome) => {},
    turn: (input: I) => {
      h.calls.push(input);
      return new Promise<TurnOutcome>((resolve) => (h.release = resolve));
    },
  };
  return h;
}

async function cycleWithin(system: System, ms = 2_000): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('the cycle waited for the turn')), ms);
  });
  try {
    await Promise.race([system.harness.runCycle('manual'), late]);
  } finally {
    clearTimeout(timer);
  }
}

test('a cycle ends while the standup turn it started is still running', async () => {
  const brain = held<StandupInput>();
  const system = fleet(
    { standup: { time: '00:00', weekdaysOnly: false } as Config['standup'] },
    {
      standupBrain: { write: brain.turn },
    },
  );
  await cycleWithin(system);
  await new Promise((r) => setImmediate(r));
  assert.equal(brain.calls.length, 1, 'the cycle started a standup turn');
  assert.equal(system.store.standups.listStandups(1)[0]?.status, 'running');

  await cycleWithin(system);
  brain.release({ kind: 'ok', usage: null, text: 'Done.' });
  await system.standup!.settled();
  assert.equal(system.store.standups.listStandups(1)[0]?.status, 'ok');
});

test('a cycle ends while the signals turn it started is still running', async () => {
  const brain = held<RefreshInput>();
  const system = fleet({ standup: { enabled: false } as never }, { signalsBrain: { refresh: brain.turn } });
  for (const n of [801, 802]) {
    system.connector.inject({ kind: 'new_issue', number: n, title: `Bug ${n}` });
    workedAsOnePart(system.store, n);
  }
  await cycleWithin(system);
  await new Promise((r) => setImmediate(r));
  assert.equal(brain.calls.length, 1, 'the cycle started a signals turn');
  assert.equal(system.store.signals.listRefreshes(1)[0]?.status, 'running');

  await cycleWithin(system);
  brain.release({ kind: 'ok', usage: null, text: JSON.stringify({ summary: 'none', signals: [] }) });
  await system.signals!.settled();
  assert.equal(system.store.signals.listRefreshes(1)[0]?.status, 'ok');
});
