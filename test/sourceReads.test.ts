import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import type { EnvironmentObservationRequest, EnvironmentObserver } from '../src/environments/observer.js';
import { preparedQuery, unanswered, WATCH_ID_COLUMN, type WatchResult } from '../src/environments/watchResult.js';
import { handleRequest, type ToolCallResult } from '../src/mcp/protocol.js';
import { NodeScriptRunner } from '../src/sources/scriptRunner.js';
import { buildFeatureTools } from '../src/supervisor/feature/featureTools.js';
import { buildModuleTools } from '../src/supervisor/module/moduleTools.js';
import { buildSupervisorTools } from '../src/supervisor/tools.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/26-source-reads.md

const FEATURE = 50;

/** Answers each query with the rows a test scripted for its text, echoing the call id as a wrapper must. */
class ScriptedObserver implements EnvironmentObserver {
  readonly asked: EnvironmentObservationRequest[] = [];
  constructor(private readonly answers: Record<string, number> = {}) {}

  observe(request: EnvironmentObservationRequest): Promise<WatchResult> {
    this.asked.push(request);
    const prepared = preparedQuery(request.query, request, request.checkId, request.kind, request.language);
    if (prepared.query === null) return Promise.resolve(unanswered(prepared.refusal));
    const n = this.answers[request.query] ?? 0;
    const rows = Array.from({ length: n }, (_, i) => ({ i, [WATCH_ID_COLUMN]: request.checkId }));
    return Promise.resolve({ rows, value: null, verdict: 'answered', detail: null });
  }

  exposure(): never {
    throw new Error('not asked');
  }
}

interface Bench {
  sys: System;
  dir: string;
  observer: ScriptedObserver;
  close(): void;
}

function bench(opts: { answers?: Record<string, number>; timeoutMs?: number; config?: Partial<Config> } = {}): Bench {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-reads-'));
  const observer = new ScriptedObserver(opts.answers);
  const sys = buildSystem(
    loadConfig({
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      environments: [
        { name: 'live', at: 'true', watch: { sources: { logs: { language: 'kql', runBy: 'harness', observe: 'x' } } } },
      ],
      ...opts.config,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      projectConfigFile: join(dir, 'absent.json'),
      environmentObserver: observer,
      errorMirror: () => {},
      ...(opts.timeoutMs === undefined ? {} : { scriptRunner: new NodeScriptRunner(dir, opts.timeoutMs) }),
    },
  );
  return {
    sys,
    dir,
    observer,
    close: () => {
      sys.store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function call(
  sys: System,
  name: string,
  args: Record<string, unknown>,
  tools = buildFeatureTools(sys.supervisor.deps, { goal: FEATURE, wakeId: 't' }),
): Promise<ToolCallResult> {
  const answer = await handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    tools,
  );
  return answer?.result as ToolCallResult;
}

function json(result: ToolCallResult): Record<string, unknown> {
  assert.notEqual(result.isError, true, result.content[0]?.text);
  return JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>;
}

const ECHO = `
const out = {
  callId: process.env.LUBBDUBB_CALL_ID,
  seen: Number(process.env.LUBBDUBB_ARG_SEEN),
  summary: 'feature ' + process.env.LUBBDUBB_ARG_FEATURE,
  rows: [{ feature: process.env.LUBBDUBB_ARG_FEATURE, since: process.env.LUBBDUBB_SINCE }],
  customers: 40,
};
console.log(JSON.stringify(out));
`;

function draft(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'feature-usage',
    description: 'How much a feature is used',
    kind: 'lookup',
    args: [
      { name: 'feature', type: 'string', description: 'The feature' },
      { name: 'seen', type: 'number', description: 'How much it looked at' },
    ],
    personal: false,
    freshMinutes: 15,
    code: ECHO,
    reason: 'to know who uses export',
    ...overrides,
  };
}

test('a script written with script_write runs with its arguments as variables, and the run is recorded', async () => {
  const b = bench();
  try {
    const wrote = json(await call(b.sys, 'script_write', draft()));
    assert.equal(wrote['script'], 'feature-usage');
    assert.ok(existsSync(join(b.dir, '.lubbdubb', 'scripts', 'feature-usage.mjs')));
    assert.ok(existsSync(join(b.dir, '.lubbdubb', 'scripts', 'feature-usage.json')));
    const listed = b.sys.supervisor.deps.reads.scripts();
    assert.deepEqual(
      listed.map((s) => [s.name, s.origin, s.author, s.reason]),
      [['feature-usage', 'local', FEATURE, 'to know who uses export']],
    );

    const reading = json(
      await call(b.sys, 'read_try', {
        read: { script: 'feature-usage', args: { feature: 'export', seen: 3 } },
        reason: 'planning',
      }),
    );
    assert.equal(reading['status'], 'answered');
    assert.equal(reading['summary'], 'feature export');
    assert.deepEqual(reading['values'], { customers: 40 });
    assert.equal((reading['rows'] as { feature: string }[])[0]?.feature, 'export');

    const run = b.sys.store.reads.getRun(reading['run'] as number);
    assert.equal(run?.owner, FEATURE);
    assert.equal(run?.status, 'answered');
    assert.equal(run?.spec.kind, 'script');
    assert.ok(
      b.sys.store.supervisor
        .listFeed({ goal: FEATURE, limit: 10 })
        .some((r) => /read_try feature-usage: answered/.test(r.text)),
    );
  } finally {
    b.close();
  }
});

test('an answer younger than freshMinutes is returned from the record; freshMinutes 0 always runs', async () => {
  const b = bench();
  try {
    await call(b.sys, 'script_write', draft());
    const args = { read: { script: 'feature-usage', args: { feature: 'export', seen: 3 } }, reason: 'r' };
    const first = json(await call(b.sys, 'read_try', args));
    const second = json(
      await call(b.sys, 'read_try', args, buildModuleTools(b.sys.supervisor.deps, { goal: -1, wakeId: 'm' })),
    );
    assert.equal(second['fromRecord'], true);
    assert.equal(second['run'], first['run']);

    await call(b.sys, 'script_write', draft({ freshMinutes: 0 }));
    const third = json(await call(b.sys, 'read_try', args));
    assert.equal(third['fromRecord'], false);
    assert.notEqual(third['run'], first['run']);
  } finally {
    b.close();
  }
});

test('a script is unknown when it ignores its call, sees nothing, fails, prints the wrong shape or runs too long', async () => {
  const b = bench({ timeoutMs: 1500 });
  try {
    const cases: [string, string, RegExp][] = [
      [
        'no-echo',
        `console.log(JSON.stringify({ callId: 'other', seen: 1, summary: 's', rows: [] }))`,
        /without the call/,
      ],
      [
        'saw-nothing',
        `console.log(JSON.stringify({ callId: process.env.LUBBDUBB_CALL_ID, seen: 0, summary: 's', rows: [] }))`,
        /nothing was seen/,
      ],
      ['fails', `process.stderr.write('bad argument\\n'); process.exit(2)`, /exited 2: bad argument/],
      ['not-json', `console.log('hello')`, /JSON/],
      ['hangs', `setTimeout(() => {}, 60_000)`, /killed/],
    ];
    for (const [name, code, why] of cases) {
      await call(b.sys, 'script_write', draft({ name, code, args: [], freshMinutes: 0 }));
      const reading = json(await call(b.sys, 'read_try', { read: { script: name }, reason: 'r' }));
      assert.equal(reading['status'], 'unknown', name);
      assert.match(String(reading['detail']), why, name);
    }
  } finally {
    b.close();
  }
});

test('a check that says pass having seen nothing is unknown, never a pass', async () => {
  const b = bench();
  try {
    const code = `console.log(JSON.stringify({ callId: process.env.LUBBDUBB_CALL_ID, verdict: 'pass', seen: 0, summary: 'ok' }))`;
    await call(b.sys, 'script_write', draft({ name: 'exports-ok', kind: 'check', args: [], code }));
    const reading = json(await call(b.sys, 'read_try', { read: { script: 'exports-ok' }, reason: 'r' }));
    assert.equal(reading['status'], 'unknown');
    assert.equal(reading['verdict'], 'unknown');
  } finally {
    b.close();
  }
});

test('a personal script’s rows reach the turn and are never stored', async () => {
  const b = bench();
  try {
    await call(b.sys, 'script_write', draft({ name: 'customer-details', personal: true }));
    const reading = json(
      await call(b.sys, 'read_try', {
        read: { script: 'customer-details', args: { feature: 'export', seen: 1 } },
        reason: 'r',
      }),
    );
    assert.equal((reading['rows'] as unknown[]).length, 1);
    assert.equal(b.sys.store.reads.getRun(reading['run'] as number)?.rows, null);
    const again = json(
      await call(b.sys, 'read_try', {
        read: { script: 'customer-details', args: { feature: 'export', seen: 1 } },
        reason: 'r',
      }),
    );
    assert.equal(again['fromRecord'], false);
  } finally {
    b.close();
  }
});

test('a project script replaces a local one of its name, and a local one may not take its name', async () => {
  const b = bench();
  try {
    await call(b.sys, 'script_write', draft());
    const dir = join(b.dir, '.claude', 'skills', 'lubbdubb-sources');
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    writeFileSync(join(dir, 'scripts', 'feature-usage.mjs'), ECHO);
    writeFileSync(
      join(dir, 'sources.json'),
      JSON.stringify({
        scripts: [{ name: 'feature-usage', description: 'Project usage', kind: 'lookup', args: [] }],
      }),
    );
    const script = b.sys.supervisor.deps.reads.library.get('feature-usage');
    assert.equal(script?.origin, 'project');
    const refused = await call(b.sys, 'script_write', draft());
    assert.equal(refused.isError, true);
    assert.match(refused.content[0]?.text ?? '', /the project's script/);
  } finally {
    b.close();
  }
});

test('a query reads a declared source bounded by {since}, trusted only beside a presence query that saw something', async () => {
  const b = bench({ answers: { 'errors | where t > {since}': 2, 'requests | where t > {since}': 5 } });
  try {
    const read = {
      source: 'logs',
      query: 'errors | where t > {since}',
      presence: 'requests | where t > {since}',
      sinceMinutes: 60,
    };
    const reading = json(await call(b.sys, 'read_try', { read, reason: 'r' }));
    assert.equal(reading['status'], 'answered');
    assert.equal(reading['rowCount'], 2);
    assert.equal(reading['seen'], 5);
    assert.equal(b.observer.asked[0]?.environment, 'live');
    assert.match(b.observer.asked[0]?.checkId ?? '', /^read-[0-9a-f]+$/);

    const quiet = json(
      await call(b.sys, 'read_try', { read: { ...read, presence: 'nothing | where t > {since}' }, reason: 'r' }),
    );
    assert.equal(quiet['status'], 'unknown');

    const unbounded = json(await call(b.sys, 'read_try', { read: { ...read, query: 'errors' }, reason: 'r' }));
    assert.equal(unbounded['status'], 'unknown');
    assert.match(String(unbounded['detail']), /\{since\}/);

    const nowhere = json(await call(b.sys, 'read_try', { read: { ...read, source: 'sql' }, reason: 'r' }));
    assert.equal(nowhere['status'], 'unknown');

    const noPresence = await call(b.sys, 'read_try', { read: { source: 'logs', query: read.query }, reason: 'r' });
    assert.equal(noPresence.isError, true);
    assert.match(noPresence.content[0]?.text ?? '', /presence/);
  } finally {
    b.close();
  }
});

test('a goal’s supervisor gets no read_try or script_write', async () => {
  const b = bench();
  try {
    const names = buildSupervisorTools(b.sys.supervisor.deps, { goal: 12, wakeId: 'g' }).map((t) => t.name);
    assert.equal(names.includes('read_try'), false);
    assert.equal(names.includes('script_write'), false);
  } finally {
    b.close();
  }
});
