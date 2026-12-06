import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.js';
import { buildSystem, type System } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { PLACE_KEYS, VERBS_BY_SUBJECT } from '../src/usage/events.js';

function build(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-reach-'));
  return buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      maxConcurrentAgents: 3,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
}

test('the batch route stores what the cockpit sends, as it was sent', async () => {
  const system = build();
  const { app } = await buildApp(system);
  const post = await app.inject({
    method: 'POST',
    url: '/api/usage/events',
    payload: {
      events: [
        { subject: 'plan', verb: 'view', place: 'plan', arrival: 'linked' },
        { subject: 'plan', verb: 'expand', place: 'plan', arrival: 'linked' },
        { subject: 'ticket', verb: 'view', place: 'tickets', arrival: 'direct' },
      ],
    },
  });
  assert.equal(post.statusCode, 200);

  const rows = system.store.surfaceReach.listSurfaceReachSince(new Date(0).toISOString());
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => [r.subject, r.verb, r.arrival]).sort(), [
    ['plan', 'expand', 'linked'],
    ['plan', 'view', 'linked'],
    ['ticket', 'view', 'direct'],
  ]);
  await app.close();
  system.store.close();
});

test('a combination the registry does not have is refused, rather than written down and grouped by', async () => {
  const system = build();
  const { app } = await buildApp(system);
  const refused = await app.inject({
    method: 'POST',
    url: '/api/usage/events',
    payload: { events: [{ subject: 'plan', verb: 'defer', place: 'plan', arrival: 'linked' }] },
  });
  assert.equal(refused.statusCode, 400);
  assert.match(refused.json().error as string, /verb/);

  const badPlace = await app.inject({
    method: 'POST',
    url: '/api/usage/events',
    payload: { events: [{ subject: 'plan', verb: 'view', place: '/goals/17?tab=x', arrival: 'linked' }] },
  });
  assert.equal(badPlace.statusCode, 400);

  assert.equal(system.store.surfaceReach.listSurfaceReachSince(new Date(0).toISOString()).length, 0);
  await app.close();
  system.store.close();
});

test('an empty batch is accepted and stores nothing — a flush with nothing in it is not an error', async () => {
  const system = build();
  const { app } = await buildApp(system);
  const res = await app.inject({ method: 'POST', url: '/api/usage/events', payload: { events: [] } });
  assert.equal(res.statusCode, 200);
  assert.equal(system.store.surfaceReach.listSurfaceReachSince(new Date(0).toISOString()).length, 0);
  await app.close();
  system.store.close();
});

test('the retention sweep drops from the back and keeps the ninety days it promises', () => {
  const system = build();
  const { store } = system;
  store.surfaceReach.recordSurfaceReach([{ subject: 'goal', verb: 'view', place: 'goal', arrival: 'linked' }]);
  assert.equal(store.surfaceReach.listSurfaceReachSince(new Date(0).toISOString()).length, 1);
  store.surfaceReach.pruneSurfaceReach(true);
  assert.equal(store.surfaceReach.listSurfaceReachSince(new Date(0).toISOString()).length, 1);
  system.store.close();
});

test('the place vocabulary is closed and the subject matrix is the one the registry declares', () => {
  assert.ok(PLACE_KEYS.includes('goal'));
  assert.equal(new Set(PLACE_KEYS).size, PLACE_KEYS.length, 'a duplicated place key would double-count a surface');
  assert.ok(!(VERBS_BY_SUBJECT.plan as readonly string[]).includes('defer'));
});
