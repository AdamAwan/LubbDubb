import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.js';
import { buildStateSnapshot } from '../src/server/stateSnapshot.js';
import { finishedGoals } from '../src/town/finished.js';
import type { TownView } from '../src/wire.js';
import { closedGoals } from '../web/src/view/celebrate.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { buildSystem, type System } from './support/system.js';

function systemOf(over: Parameters<typeof loadConfig>[0] = {}): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-town-'));
  const config = loadConfig({
    selfUpdate: { enabled: false } as never,
    auth: { enabled: false } as never,
    dbPath: ':memory:',
    deskRoot: join(dir, 'desk'),
    worktreeRoot: join(dir, 'wt'),
    heartbeatIntervalMs: 999_999,
    town: { enabled: true },
    ...over,
  });
  return buildSystem(config, { worktrees: new FakeWorktreeManager() });
}

/** Goals the tracker closed, off the live world: judged done, more work, delivered, and never judged. */
function closeGoals(
  system: System,
  goals: readonly { number: number; verdict: 'done' | 'more_work' | null; complete?: boolean }[],
): void {
  const at = new Date(Date.now() + 1000).toISOString();
  const { store } = system;
  for (const { number, verdict, complete = true } of goals) {
    const originRef = `issue:${String(number)}`;
    store.runs.recordIssueRun({
      originRef,
      issueNumber: number,
      title: `Goal ${String(number)}`,
      body: '',
      labels: [],
      linkedPrNumber: null,
      workItemState: null,
      complete,
    });
    if (verdict !== null) store.verdicts.recordIssueConclusion({ originRef, verdict, note: '', by: 'operator' });
  }
  const item = { labels: [], state: 'closed' as const, workItemState: null, url: null, createdAt: at, changedAt: at };
  store.tickets.recordSweep(
    at,
    goals.map(({ number }) => ({ ...item, number, title: `Goal ${String(number)}` })),
  );
}

const GOALS = [
  { number: 901, verdict: 'done' as const },
  { number: 902, verdict: 'more_work' as const },
  { number: 903, verdict: null },
  { number: 904, verdict: 'done' as const },
];

test('the town counts a goal finished exactly where the cockpit celebrates it', () => {
  const system = systemOf();
  closeGoals(system, GOALS);
  const cockpit = closedGoals(buildStateSnapshot(system)).map((goal) => goal.ref);
  const town = finishedGoals(system.store, { containerTypes: [] }, new Set()).map((goal) => goal.ref);
  assert.deepEqual(town.sort(), cockpit.sort());
  assert.deepEqual(town, ['issue:901', 'issue:904']);
  system.store.close();
});

test('a dismissed goal that was finished is still history, and an abandoned one is not', () => {
  const system = systemOf();
  closeGoals(system, [...GOALS, { number: 905, verdict: 'done', complete: false }]);
  const refs = () => finishedGoals(system.store, { containerTypes: [] }, new Set()).map((goal) => goal.ref);
  assert.deepEqual(refs(), ['issue:901', 'issue:904', 'issue:905']);
  system.store.runs.dismissIssueRun('issue:901');
  system.store.runs.dismissIssueRun('issue:905');
  assert.deepEqual(refs(), ['issue:901', 'issue:904']);
  system.store.close();
});

test('a cycle founds the town, pays for what finishes after, and the routes change it', async () => {
  const system = systemOf();
  const { app } = await buildApp(system);
  const post = (url: string, payload: object = {}) => app.inject({ method: 'POST', url, payload });
  const view = async (): Promise<TownView> => (await app.inject({ method: 'GET', url: '/api/town' })).json();
  assert.equal((await app.inject({ method: 'GET', url: '/api/town' })).statusCode, 404, 'not founded yet');
  assert.equal(buildStateSnapshot(system).town, null);

  await system.harness.runCycle('manual');
  const founded = await view();
  closeGoals(system, GOALS);
  await system.harness.runCycle('manual');
  const glance = buildStateSnapshot(system).town;
  assert.equal(glance?.goals, founded.goals + 2);
  assert.deepEqual(glance?.paid['issue:901'], { cogs: 12, freeGo: true });
  assert.equal(glance?.cogs, 124);

  const [pick] = (await view()).picks;
  assert.ok(pick);
  assert.equal((await post('/api/town/pick', { goal: pick.goal, thing: 'nothing' })).statusCode, 400);
  assert.equal((await post('/api/town/pick', { goal: 'x', thing: 'pond' })).statusCode, 400);
  const picked = await post('/api/town/pick', { goal: pick.goal, thing: pick.offers[0]!.thing });
  assert.deepEqual([picked.statusCode, picked.json()], [200, { ok: true }]);

  const toy = await post('/api/town/toy');
  assert.equal(toy.statusCode, 200);
  assert.deepEqual(Object.keys(toy.json() as object), ['toy', 'name']);

  const twice = await Promise.all([1, 2].map(() => post('/api/town/buy', { kind: 'outfit', item: 'miner' })));
  assert.deepEqual(twice.map((reply) => reply.statusCode).sort(), [200, 409], 'a double click buys once');
  assert.equal((await post('/api/town/buy', { kind: 'toy', item: 'duck' })).statusCode, 400);
  assert.equal((await view()).cogs, 89);

  const robot = (await view()).crew[0]!;
  assert.equal((await post(`/api/town/robots/${String(robot.id)}`, { name: 'Bob', outfit: 'miner' })).statusCode, 200);
  assert.equal((await post('/api/town/robots/zero', { name: 'Bob' })).statusCode, 400);
  assert.equal((await view()).crew[0]?.name, 'Bob');
  assert.equal((await post('/api/town/islands/square/theme', { theme: 'moon' })).statusCode, 409);
  assert.equal((await post('/api/town/islands/square/theme', { theme: 'seaside' })).statusCode, 200);
  assert.equal((await post('/api/town/features/123456/roof', { roof: 'crown' })).statusCode, 404);
  await app.close();
  system.store.close();
});

test('switched off, every route says so and the state carries nothing', async () => {
  assert.equal(loadConfig({}).town.enabled, false, 'off unless it is asked for');
  const system = systemOf({ town: { enabled: false } });
  const { app } = await buildApp(system);
  await system.harness.runCycle('manual');
  assert.equal(buildStateSnapshot(system).town, null);
  const got = await app.inject({ method: 'GET', url: '/api/town' });
  assert.deepEqual([got.statusCode, got.json()], [404, { error: 'Robot Town is switched off.' }]);
  for (const [url, payload] of [
    ['/api/town/toy', {}],
    ['/api/town/buy', { kind: 'outfit', item: 'miner' }],
    ['/api/town/pick', { goal: 1, thing: 'pond' }],
  ] as const)
    assert.equal((await app.inject({ method: 'POST', url, payload })).statusCode, 404);
  await app.close();
  system.store.close();
});

function filesIn(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesIn(path) : [path];
  });
}

test('the town is a lens: nothing that decides or speaks to an agent reads it', () => {
  const dirs = ['src/dispatcher', 'src/supervisor', 'src/mcp', 'src/agents', 'docs/prompt-templates'];
  for (const file of dirs.flatMap(filesIn)) {
    const text = readFileSync(file, 'utf8');
    assert.ok(!/town\/|\.town\b|robot[- ]town/i.test(text), `${file} must not know the town exists`);
  }
});

test('only the toy machine is left to chance', () => {
  const lucky = filesIn('src/town').filter((file) => /Math\.random|randomInt\(/.test(readFileSync(file, 'utf8')));
  assert.deepEqual(lucky, [join('src/town', 'keeper.ts')]);
});
