import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import { DEFAULT_SOURCES } from '../src/sources/sources.js';
import { handleRequest, type McpTool, type ToolCallResult } from '../src/mcp/protocol.js';
import { buildModuleTools } from '../src/supervisor/module/moduleTools.js';
import { buildSupervisorTools } from '../src/supervisor/tools.js';
import type { SupervisorEventKind } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/26-source-reads.md#standing-reads

const GOAL = 12;
const START = Date.parse('2026-12-04T09:00:00.000Z');

/** A lookup that answers whatever state.json in the repository says, so a test sets each reading. */
const STATE_SCRIPT = `
import { readFileSync } from 'node:fs';
const state = JSON.parse(readFileSync('state.json', 'utf8'));
if (state.fail) process.exit(3);
console.log(JSON.stringify({ callId: process.env.LUBBDUBB_CALL_ID, seen: state.seen, summary: 'errors ' + state.errors, rows: [], errors: state.errors }));
`;

interface Bench {
  sys: System;
  dir: string;
  brain: ScriptedBrain;
  clock: { at: number };
  setState(state: Record<string, unknown>): void;
  close(): void;
}

function bench(config: Partial<Config> = {}): Bench {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-standing-'));
  const brain = new ScriptedBrain();
  const clock = { at: START };
  const sys = buildSystem(
    loadConfig({
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      ...config,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      projectConfigFile: join(dir, 'absent.json'),
      supervisorBrain: brain,
      errorMirror: () => {},
    },
  );
  sys.supervisor.deps.now = () => new Date(clock.at);
  sys.supervisor.deps.reads.library.write(
    {
      name: 'error-count',
      description: 'Errors since',
      kind: 'lookup',
      args: [],
      personal: false,
      freshMinutes: 0,
      code: STATE_SCRIPT,
      author: GOAL,
      reason: 'test',
    },
    new Date(START).toISOString(),
  );
  const setState = (state: Record<string, unknown>) => writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
  setState({ seen: 5, errors: 0 });
  sys.store.supervisor.ensure(GOAL);
  return {
    sys,
    dir,
    brain,
    clock,
    setState,
    close: () => {
      sys.store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function call(tools: McpTool[], name: string, args: Record<string, unknown>): Promise<ToolCallResult> {
  const answer = await handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    tools,
  );
  return answer?.result as ToolCallResult;
}

function goalTools(b: Bench): McpTool[] {
  return buildSupervisorTools(b.sys.supervisor.deps, { goal: GOAL, wakeId: 'w' });
}

function text(result: ToolCallResult): string {
  return result.content[0]?.text ?? '';
}

const REGISTER = {
  read: { script: 'error-count' },
  everyMinutes: 60,
  condition: { kind: 'number', field: 'errors', op: '>', value: 0 },
  deliver: 'wake',
  reason: 'watch checkout errors',
};

async function register(b: Bench, overrides: Record<string, unknown> = {}, tools = goalTools(b)): Promise<number> {
  const result = await call(tools, 'read_register', { ...REGISTER, ...overrides });
  assert.notEqual(result.isError, true, text(result));
  return (JSON.parse(text(result)) as { read: number }).read;
}

/** Moves the clock past the next reading and runs the desk once. */
async function tick(b: Bench, minutes = 61): Promise<void> {
  b.clock.at += minutes * 60_000;
  b.sys.supervisor.standingReads.run();
  await b.sys.supervisor.standingReads.settled();
}

function events(b: Bench, kind: SupervisorEventKind, goal = GOAL) {
  return b.sys.store.supervisor.undeliveredEvents(goal).filter((e) => e.kind === kind);
}

test('registering dry-runs the read and refuses an unknown one, a personal script, a short cadence or a full owner', async () => {
  const b = bench({ sources: { ...DEFAULT_SOURCES, readsPerOwner: 1 } });
  try {
    b.setState({ seen: 0, errors: 0 });
    const blind = await call(goalTools(b), 'read_register', REGISTER);
    assert.equal(blind.isError, true);
    assert.match(text(blind), /dry run answered unknown: nothing was seen/);

    b.setState({ seen: 5, errors: 0 });
    const fast = await call(goalTools(b), 'read_register', { ...REGISTER, everyMinutes: 5 });
    assert.match(text(fast), /at most every 15 minutes/);

    const id = await register(b);
    const read = b.sys.store.reads.getStanding(id);
    assert.equal(read?.owner, GOAL);
    assert.equal(read?.lastAnswered, 'errors 0');
    assert.equal(b.sys.store.reads.getRun(read!.lastRunId!)?.status, 'answered');

    const full = await call(goalTools(b), 'read_register', REGISTER);
    assert.match(text(full), /already hold 1 standing reads; the most is 1/);

    b.sys.supervisor.deps.reads.library.write(
      {
        name: 'who',
        description: 'People',
        kind: 'lookup',
        args: [],
        personal: true,
        freshMinutes: 0,
        code: STATE_SCRIPT,
        author: GOAL,
        reason: 'r',
      },
      new Date(START).toISOString(),
    );
    b.sys.store.reads.endStanding(id, 'stopped', 'test');
    const personal = await call(goalTools(b), 'read_register', { ...REGISTER, read: { script: 'who' } });
    assert.match(text(personal), /personal script/);
  } finally {
    b.close();
  }
});

test("a proof read the harness set up does not count against the owner's cap", async () => {
  const b = bench({ sources: { ...DEFAULT_SOURCES, readsPerOwner: 1 } });
  try {
    b.sys.store.reads.addStanding({
      owner: GOAL,
      spec: { kind: 'script', script: 'error-count', args: {}, sinceMinutes: 60 },
      everyMinutes: 60,
      untilAt: null,
      condition: { kind: 'always' },
      deliver: 'next',
      reason: 'proof',
      nextDueAt: new Date(START).toISOString(),
      lastRunId: null,
      lastAnswered: null,
      proofItem: 'w1',
    });
    await register(b);
    const full = await call(goalTools(b), 'read_register', REGISTER);
    assert.match(text(full), /already hold 1 standing reads; the most is 1/);
  } finally {
    b.close();
  }
});

test('a condition that keeps matching tells its owner once per episode, and again only after it clears', async () => {
  const b = bench();
  try {
    await register(b);
    await tick(b);
    assert.equal(events(b, 'read_matched').length, 0, 'no errors yet');

    b.setState({ seen: 5, errors: 2 });
    await tick(b);
    await tick(b);
    const matched = events(b, 'read_matched');
    assert.equal(matched.length, 1, 'one episode, one event');
    assert.match(matched[0]!.summary, /errors > 0\): errors 2/);
    assert.equal(matched[0]!.held, false);

    b.setState({ seen: 0, errors: 0 });
    await tick(b);
    assert.equal(events(b, 'read_matched').length, 1, 'an unknown reading neither matches nor clears');
    b.setState({ seen: 5, errors: 0 });
    await tick(b);
    b.setState({ seen: 5, errors: 4 });
    await tick(b);
    assert.equal(events(b, 'read_matched').length, 2, 'a second episode');
  } finally {
    b.close();
  }
});

test('every reading is stored, matched or not, and the desk never runs a read before it is due', async () => {
  const b = bench();
  try {
    const id = await register(b);
    await tick(b, 10);
    assert.equal(b.sys.store.reads.standingRuns(id, 10).length, 0);
    await tick(b, 55);
    await tick(b, 61);
    assert.equal(b.sys.store.reads.standingRuns(id, 10).length, 2);
  } finally {
    b.close();
  }
});

test('deliver next holds the event for the owner’s next wake without causing one', async () => {
  const b = bench();
  try {
    await register(b, { condition: { kind: 'always' }, deliver: 'next' });
    await tick(b);
    const held = events(b, 'read_matched');
    assert.equal(held.length, 1);
    assert.equal(held[0]!.held, true);
    assert.deepEqual(b.sys.store.supervisor.goalsWithUndeliveredEvents(), []);

    b.sys.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'news', dedupeKey: 'news' });
    b.sys.supervisor.desk.run();
    await b.sys.supervisor.desk.settled();
    assert.equal(b.brain.turns.length, 1);
    assert.match(b.brain.turns[0]!.message, /read_matched/);
    assert.match(b.brain.turns[0]!.message, /### Your standing reads/);
    assert.match(
      b.brain.turns[0]!.message,
      /#1 error-count, every 60 min, every reading, deliver next — last answered/,
    );
    assert.equal(b.sys.store.supervisor.undeliveredEvents(GOAL).length, 0);
  } finally {
    b.close();
  }
});

test('three unknown readings in a row are news for a live owner, and for the fleet where the owner is not live', async () => {
  const b = bench();
  try {
    await register(b);
    const moduleRead = await register(b, {}, buildModuleTools(b.sys.supervisor.deps, { goal: -1, wakeId: 'm' }));
    b.setState({ fail: true });
    await tick(b);
    await tick(b);
    assert.equal(events(b, 'read_failing').length, 0);
    await tick(b);
    const failing = events(b, 'read_failing');
    assert.equal(failing.length, 1);
    assert.match(failing[0]!.summary, /unknown 3 times in a row: the script exited 3/);
    const fleet = events(b, 'read_failing', 0);
    assert.equal(fleet.length, 1);
    assert.equal(fleet[0]!.payload['read'], moduleRead);
    await tick(b);
    assert.equal(events(b, 'read_failing').length, 1, 'once per streak');
  } finally {
    b.close();
  }
});

test('a read ends at its end, waking its owner once, and with its owner retired', async () => {
  const b = bench();
  try {
    const id = await register(b, { forHours: 2 });
    await tick(b, 61);
    await tick(b, 61);
    assert.equal(b.sys.store.reads.getStanding(id)?.status, 'ended');
    assert.equal(events(b, 'read_ended').length, 1);

    const other = await register(b);
    b.sys.store.supervisor.retire(GOAL);
    await tick(b);
    assert.equal(b.sys.store.reads.getStanding(other)?.status, 'ended');
    assert.equal(b.sys.store.reads.getStanding(other)?.endedWhy, 'its owner retired');
  } finally {
    b.close();
  }
});

test('at most readsPerPulse run in one pulse, the longest overdue first; the rest wait', async () => {
  const b = bench({ sources: { ...DEFAULT_SOURCES, readsPerPulse: 2 } });
  try {
    const ids = [await register(b), await register(b), await register(b)];
    await tick(b);
    const ran = ids.map((id) => b.sys.store.reads.standingRuns(id, 10).length);
    assert.deepEqual(ran, [1, 1, 0]);
    b.sys.supervisor.standingReads.run();
    await b.sys.supervisor.standingReads.settled();
    assert.equal(b.sys.store.reads.standingRuns(ids[2]!, 10).length, 1);
  } finally {
    b.close();
  }
});

test('an owner changes and stops only its own reads', async () => {
  const b = bench();
  try {
    const id = await register(b);
    const module = buildModuleTools(b.sys.supervisor.deps, { goal: -1, wakeId: 'm' });
    const theirs = await call(module, 'read_stop', { id, reason: 'not mine' });
    assert.match(text(theirs), /you hold no standing read #1/);

    const changed = await call(goalTools(b), 'read_change', {
      id,
      everyMinutes: 30,
      deliver: 'next',
      reason: 'quieter',
    });
    assert.notEqual(changed.isError, true, text(changed));
    assert.equal(b.sys.store.reads.getStanding(id)?.everyMinutes, 30);
    assert.equal(b.sys.store.reads.getStanding(id)?.deliver, 'next');

    await call(goalTools(b), 'read_stop', { id, reason: 'done' });
    assert.equal(b.sys.store.reads.getStanding(id)?.status, 'stopped');
  } finally {
    b.close();
  }
});
