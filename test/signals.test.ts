import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import { buildApp } from '../src/server/app.js';
import { parseSignals } from '../src/signals/answer.js';
import type { RefreshInput, SignalsBrain } from '../src/signals/brain.js';
import { Store } from '../src/store/store.js';
import type { TurnOutcome } from '../src/supervisor/brain.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';
import { workedAsOnePart } from './support/plans.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/signals.md

const FRESH = { minFreshMinutes: 15, maxFreshMinutes: 10_080 };

test('an answer keeps well-named signals with a summary, each once, and clamps how long they stay fresh', () => {
  const parsed = parseSignals(
    'Looked them up.\n```json\n' +
      JSON.stringify({
        summary: 'Goals and usage',
        signals: [
          { name: 'company-goals', summary: ' Ship exports ', freshForMinutes: 99_999 },
          { name: 'Usage', summary: 'bad name' },
          { name: 'company-goals', summary: 'again' },
          { name: 'live-bugs', summary: '' },
          { name: 'feature-usage', summary: 'x'.repeat(5_000), freshForMinutes: 1 },
          { name: 'no-minutes', summary: 'kept' },
        ],
      }) +
      '\n```',
    FRESH,
  );
  assert.ok(parsed.ok);
  assert.equal(parsed.summary, 'Goals and usage');
  assert.deepEqual(
    parsed.signals.map((s) => [s.name, s.freshForMinutes]),
    [
      ['company-goals', 10_080],
      ['feature-usage', 15],
      ['no-minutes', 15],
    ],
  );
  assert.equal(parsed.signals[0]!.summary, 'Ship exports');
  assert.equal(parsed.signals[1]!.summary.length, 2_000);
  assert.deepEqual(parsed.dropped, ['Usage', 'company-goals', 'live-bugs']);
});

test('an answer keeps at most thirty signals; an empty list is an answer, no list is not', () => {
  const many = Array.from({ length: 35 }, (_, i) => ({ name: `s-${i}`, summary: 'v', freshForMinutes: 60 }));
  const parsed = parseSignals(JSON.stringify({ signals: many }), FRESH);
  assert.ok(parsed.ok);
  assert.equal(parsed.signals.length, 30);
  assert.equal(parsed.dropped.length, 5);
  assert.ok(parseSignals('{"signals":[]}', FRESH).ok);
  assert.equal(parseSignals('nothing here', FRESH).ok, false);
  assert.equal(parseSignals('{"summary":"done"}', FRESH).ok, false);
});

class ScriptedRefresher implements SignalsBrain {
  readonly calls: RefreshInput[] = [];
  constructor(private readonly answer: (input: RefreshInput) => TurnOutcome) {}
  async refresh(input: RefreshInput): Promise<TurnOutcome> {
    this.calls.push(input);
    return this.answer(input);
  }
}

const answering = (signals: { name: string; summary: string; freshForMinutes: number }[]) => (): TurnOutcome => ({
  kind: 'ok',
  usage: null,
  text: JSON.stringify({ summary: 'Refreshed', signals }),
});

const goals = answering([{ name: 'company-goals', summary: 'Q4: exports', freshForMinutes: 1_440 }]);

function fleet(brain: SignalsBrain, overrides: Partial<Config> = {}): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-signals-'));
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
      standup: { enabled: false } as never,
      ...overrides,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      projectConfigFile: join(dir, 'absent.json'),
      errorMirror: () => {},
      signalsBrain: brain,
    },
  );
}

async function contention(system: System): Promise<void> {
  for (const n of [801, 802]) {
    system.connector.inject({ kind: 'new_issue', number: n, title: `Bug ${n}` });
    workedAsOnePart(system.store, n);
  }
  await cycle(system);
}

async function cycle(system: System): Promise<void> {
  await system.harness.runCycle('manual');
  await system.signals!.settled();
}

/** Stores a signal as if a refresh had kept it, already stale when `minutes` is negative. */
function seed(system: System, name: string, summary: string, minutes: number): void {
  system.store.signals.startRefresh(`seed-${name}`);
  system.store.signals.endRefresh(`seed-${name}`, {
    status: 'ok',
    summary: 'seeded',
    costUsd: null,
    signals: [{ name, summary, freshForMinutes: minutes }],
  });
}

const feedKinds = (system: System) =>
  system.store.supervisor
    .listFeed({ limit: 20 })
    .filter((r) => r.goal === null && r.text.startsWith('Signals:'))
    .map((r) => r.kind);

test('with nothing stored and work waiting, a turn refreshes and the summaries are kept', async () => {
  const brain = new ScriptedRefresher(goals);
  const system = fleet(brain);
  await contention(system);

  assert.equal(brain.calls.length, 1);
  assert.match(brain.calls[0]!.message, /no project signal is stored/);
  assert.match(brain.calls[0]!.message, /work is waiting for a slot/);
  const [kept] = system.store.signals.listSignals();
  assert.equal(kept?.name, 'company-goals');
  assert.equal(kept?.summary, 'Q4: exports');
  assert.equal(system.store.signals.listRefreshes(1)[0]?.status, 'ok');
  assert.deepEqual(feedKinds(system), ['decided', 'woke']);

  await cycle(system);
  assert.equal(brain.calls.length, 1, 'fresh signals are not fetched again');
});

test('a stale signal is shown as stale and refreshed; a fresh one is shown and left alone', async () => {
  const brain = new ScriptedRefresher(goals);
  const system = fleet(brain);
  seed(system, 'company-goals', 'Q3: imports', -1);
  seed(system, 'feature-usage', '40 accounts a week', 60);
  await contention(system);

  assert.equal(brain.calls.length, 1);
  const message = brain.calls[0]!.message;
  assert.match(message, /1 signal\(s\) are stale \(company-goals\)/);
  assert.match(message, /`company-goals`[\s\S]*\*\*stale\*\*[\s\S]*Q3: imports/);
  assert.match(message, /`feature-usage`[\s\S]*fresh until/);
  const byName = new Map(system.store.signals.listSignals().map((s) => [s.name, s.summary]));
  assert.equal(byName.get('company-goals'), 'Q4: exports');
  assert.equal(byName.get('feature-usage'), '40 accounts a week');
});

test('a stale signal a successful refresh leaves out keeps its summary and is not asked for again until minFreshMinutes pass', async () => {
  const brain = new ScriptedRefresher(goals);
  const system = fleet(brain);
  seed(system, 'live-bugs', 'Export timeout: 12 customers', -1);
  const before = system.store.signals.listSignals()[0]!;
  await contention(system);
  assert.equal(brain.calls.length, 1);

  const left = system.store.signals.listSignals().find((s) => s.name === 'live-bugs');
  assert.equal(left?.summary, 'Export timeout: 12 customers');
  assert.equal(left?.fetchedAt, before.fetchedAt);
  const retryIn = Date.parse(left!.freshUntil) - Date.now();
  assert.ok(retryIn > 14 * 60_000 && retryIn <= 15 * 60_000, `retried in ${retryIn} ms`);

  await cycle(system);
  assert.equal(brain.calls.length, 1, 'the unreachable signal waits for its retry');
});

test('fresh signals, or no consumer that needs them soon, wake nothing', async () => {
  const fresh = new ScriptedRefresher(goals);
  const stocked = fleet(fresh);
  seed(stocked, 'company-goals', 'Q4', 60);
  await contention(stocked);
  assert.equal(fresh.calls.length, 0);

  const idle = new ScriptedRefresher(goals);
  await contention(fleet(idle, { maxConcurrentAgents: 5 }));
  assert.equal(idle.calls.length, 0, 'no waiting work and no standup due');

  const off = new ScriptedRefresher(goals);
  await contention(fleet(off, { signals: { enabled: false } as never }));
  assert.equal(off.calls.length, 0);
});

test('a failed refresh keeps the old summaries and is recorded as failed', async () => {
  const brain = new ScriptedRefresher(() => ({ kind: 'ok', usage: null, text: 'I could not reach the logs.' }));
  const system = fleet(brain);
  seed(system, 'live-bugs', '3 customers hit the export bug', -1);
  await contention(system);

  assert.equal(brain.calls.length, 1);
  assert.equal(system.store.signals.listRefreshes(1)[0]?.status, 'failed');
  assert.match(system.store.signals.listRefreshes(1)[0]?.summary ?? '', /no JSON/);
  assert.equal(system.store.signals.listSignals()[0]?.summary, '3 customers hit the export bug');
  assert.equal(feedKinds(system)[0], 'error');
});

test('a usage limit pauses refreshes until its reset', async () => {
  const resetsAt = new Date(Date.now() + 3 * 60 * 60_000).toISOString();
  const brain = new ScriptedRefresher(() => ({ kind: 'limited', resetsAt, usage: null }));
  const system = fleet(brain);
  await contention(system);
  await cycle(system);
  assert.equal(brain.calls.length, 1);
  assert.equal(system.store.signals.listRefreshes(1)[0]?.status, 'limited');
});

test('the hourly budget holds further turns', async () => {
  const brain = new ScriptedRefresher(() => ({ kind: 'failed', why: 'boom', usage: null }));
  const system = fleet(brain, { signals: { wakesPerHour: 1 } as never });
  await contention(system);
  await cycle(system);
  await cycle(system);
  assert.equal(brain.calls.length, 1);
  assert.equal(feedKinds(system).filter((k) => k === 'refused').length, 1, 'the hold is said once');
});

test('a refresh a restart left running is marked failed', async () => {
  const system = fleet(new ScriptedRefresher(goals), { maxConcurrentAgents: 5 });
  system.store.signals.startRefresh('orphan');
  system.signals!.start();
  const [orphan] = system.store.signals.listRefreshes(1);
  assert.equal(orphan?.status, 'failed');
  assert.match(orphan?.summary ?? '', /restarted/);
});

test('a signal no refresh returned since the cutoff is removed; a running refresh outlives retention', () => {
  let now = '2026-01-01T00:00:00.000Z';
  const store = new Store(':memory:', () => now);
  store.signals.startRefresh('old');
  store.signals.endRefresh('old', {
    status: 'ok',
    summary: 'ok',
    costUsd: null,
    signals: [{ name: 'gone-quiet', summary: 'v', freshForMinutes: 60 }],
  });
  now = '2026-01-20T00:00:00.000Z';
  store.signals.startRefresh('new');
  store.signals.endRefresh('new', {
    status: 'ok',
    summary: 'ok',
    costUsd: null,
    signals: [{ name: 'still-here', summary: 'v', freshForMinutes: 60 }],
  });
  assert.equal(store.signals.dropSignalsFetchedBefore('2026-01-06T00:00:00.000Z'), 1);
  assert.deepEqual(
    store.signals.listSignals().map((s) => s.name),
    ['still-here'],
  );
  store.signals.startRefresh('running');
  store.signals.deleteRefreshesBefore('2999-01-01T00:00:00.000Z');
  assert.deepEqual(
    store.signals.listRefreshes(5).map((r) => r.id),
    ['running'],
  );
  store.close();
});

class HeldRefresher implements SignalsBrain {
  readonly calls: RefreshInput[] = [];
  release: (o: TurnOutcome) => void = () => {};
  refresh(input: RefreshInput): Promise<TurnOutcome> {
    this.calls.push(input);
    return new Promise<TurnOutcome>((resolve) => (this.release = resolve));
  }
}

test('GET /api/signals shows each stored signal with whether it is stale, and the newest refreshes', async () => {
  const system = fleet(new ScriptedRefresher(goals), { maxConcurrentAgents: 5 });
  seed(system, 'company-goals', 'Q3: imports', -1);
  seed(system, 'feature-usage', '40 accounts a week', 60);
  const { app } = await buildApp(system);
  const res = await app.inject({ method: 'GET', url: '/api/signals?limit=1' });
  assert.equal(res.statusCode, 200);
  const body = res.json() as {
    available: boolean;
    signals: { name: string; stale: boolean; summary: string }[];
    refreshes: { id: string }[];
  };
  assert.equal(body.available, true);
  assert.deepEqual(
    body.signals.map((s) => [s.name, s.stale]),
    [
      ['company-goals', true],
      ['feature-usage', false],
    ],
  );
  assert.deepEqual(
    body.refreshes.map((r) => r.id),
    ['seed-feature-usage'],
  );
  assert.equal((await app.inject({ method: 'GET', url: '/api/signals?limit=51' })).statusCode, 400);
  await app.close();
});

test('POST /api/signals/refresh asks for every signal now, even fresh ones with nobody waiting, and refuses while one runs', async () => {
  const brain = new HeldRefresher();
  const system = fleet(brain, { maxConcurrentAgents: 5, signals: { enabled: false } as never });
  seed(system, 'feature-usage', '40 accounts a week', 60);
  const { app } = await buildApp(system);
  const first = await app.inject({ method: 'POST', url: '/api/signals/refresh' });
  assert.equal(first.statusCode, 202);
  const busy = await app.inject({ method: 'POST', url: '/api/signals/refresh' });
  assert.equal(busy.statusCode, 409);
  assert.match((busy.json() as { error: string }).error, /already/);
  await new Promise((r) => setImmediate(r));
  assert.equal(brain.calls.length, 1);
  assert.match(brain.calls[0]!.message, /operator asked for every signal/);
  assert.doesNotMatch(brain.calls[0]!.message, /leave it out/);
  brain.release(goals());
  await system.signals!.settled();
  const [refresh] = system.store.signals.listRefreshes(1);
  assert.equal(refresh?.id, (first.json() as { id: string }).id);
  assert.equal(refresh?.status, 'ok');
  await app.close();
});

test('POST /api/signals/refresh is refused while refreshes are paused on a usage limit, and where no turn can launch', async () => {
  const resetsAt = new Date(Date.now() + 3 * 60 * 60_000).toISOString();
  const brain = new ScriptedRefresher(() => ({ kind: 'limited', resetsAt, usage: null }));
  const system = fleet(brain, { maxConcurrentAgents: 5 });
  const { app } = await buildApp(system);
  assert.equal((await app.inject({ method: 'POST', url: '/api/signals/refresh' })).statusCode, 202);
  await system.signals!.settled();
  const paused = await app.inject({ method: 'POST', url: '/api/signals/refresh' });
  assert.equal(paused.statusCode, 409);
  assert.match((paused.json() as { error: string }).error, /usage limit/);
  assert.equal(brain.calls.length, 1);
  await app.close();

  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-signals-'));
  const bare = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      auth: { enabled: false } as never,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
  assert.equal(bare.signals, null);
  const none = await buildApp(bare);
  assert.equal((await none.app.inject({ method: 'POST', url: '/api/signals/refresh' })).statusCode, 409);
  assert.equal(
    ((await none.app.inject({ method: 'GET', url: '/api/signals' })).json() as { available: boolean }).available,
    false,
  );
  await none.app.close();
});
