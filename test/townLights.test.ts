import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestRoofs } from '../src/town/roofs.js';
import { DAY, TownWorld } from './support/townWorld.js';

const REF = 'issue:1';

function watched(): TownWorld {
  const world = new TownWorld();
  world.town.scan();
  world.finish(1, { feature: 50 });
  world.town.scan();
  return world;
}

const floor = (world: TownWorld): string[] => {
  const { light, why } = world.view().islands[0]!.buildings[0]!.floors[0]!;
  return [light, why];
};

function declare(world: TownWorld): void {
  world.store.watches.ingestGoalWatch(REF, [
    {
      id: 'errors',
      seq: 1,
      kind: 'signal',
      title: 'No errors',
      query: 'errors',
      presence: null,
      tolerate: 0,
      expectUnder: null,
      expectOver: null,
      expectBaseline: false,
      unit: null,
      why: null,
      source: null,
    },
  ]);
}

function read(world: TownWorld, verdict: 'clean' | 'regressed' | 'unknown', environment = 'staging'): void {
  world.store.watches.recordWatchReading({
    goalRef: REF,
    environment,
    checkId: 'errors',
    verdict,
    rows: 0,
    value: null,
    detail: null,
  });
}

function open(world: TownWorld, environment = 'staging'): void {
  const openedAt = world.time();
  const settlesAt = new Date(Date.parse(openedAt) + 2 * DAY).toISOString();
  world.store.watches.openWatchWindow({ goalRef: REF, environment, openedAt, settlesAt });
}

test('with no watch the curtains are shut', () => {
  assert.deepEqual(floor(watched()), ['curtains', 'Nobody is watching this one.']);
});

test('a declared watch lights the floor only once every window has ended clean', () => {
  const world = watched();
  declare(world);
  assert.deepEqual(floor(world), ['dark', 'It has not been released yet.']);
  open(world);
  read(world, 'clean');
  assert.deepEqual(floor(world), ['dark', 'Still being watched until 4 Mar.']);
  world.store.watches.settleWatchWindow(REF, 'staging');
  assert.equal(floor(world)[0], 'lit');
  open(world, 'production');
  world.store.watches.settleWatchWindow(REF, 'production');
  assert.deepEqual(floor(world), ['dark', 'The watch ended, but it could not be read.']);
  world.wait(1000);
  read(world, 'regressed', 'production');
  assert.deepEqual(floor(world), ['dark', 'The watch came back with a problem.']);
  world.wait(1000);
  read(world, 'clean', 'production');
  assert.equal(floor(world)[0], 'lit');
});

test('a watch asked for and not written or not agreed is dark', () => {
  const world = watched();
  world.store.watches.oweWatchPlan(REF);
  assert.deepEqual(floor(world), ['dark', 'Its watch has not been written yet.']);
});

test('a proof plan with a watch is read by its evidence', () => {
  const world = watched();
  const item = { id: 'logs', kind: 'watch' as const, what: 'logs', how: 'read', passWhen: 'clean' };
  const say = (verdict: 'pass' | 'fail' | 'unknown', seen: number): void => {
    world.store.supervisor.recordEvidence({
      goal: 1,
      item: 'logs',
      environment: null,
      verdict,
      seen,
      summary: '',
      detail: '',
      capture: null,
      byAgent: null,
    });
  };
  world.store.supervisor.ensure(1);
  world.store.supervisor.writeProofPlan({ goal: 1, items: [{ ...item, kind: 'test' }], doneWhen: '' });
  assert.equal(floor(world)[0], 'curtains', 'a plan that watches nothing');
  world.store.supervisor.writeProofPlan({ goal: 1, items: [item], doneWhen: '' });
  assert.deepEqual(floor(world), ['dark', 'It has not been released yet.']);
  const ends = new Date(Date.parse(world.time()) + DAY).toISOString();
  world.store.supervisor.setWatch(1, world.time(), ends);
  say('pass', 12);
  assert.equal(floor(world)[1], 'Still being watched until 3 Mar.');
  world.wait(2 * DAY);
  assert.equal(floor(world)[0], 'lit');
  say('pass', 0);
  assert.equal(floor(world)[1], 'The watch ended, but it could not be read.');
  say('fail', 3);
  assert.equal(floor(world)[1], 'The watch came back with a problem.');
});

test('a roof comes from the title, and neighbours do not share one while there are others', () => {
  const roofs = suggestRoofs([
    { number: 3, title: 'Search by colour' },
    { number: 1, title: 'Search by name' },
    { number: 2, title: 'Nothing in particular' },
  ]);
  assert.equal(roofs.get(1), 'telescope');
  assert.equal(roofs.get(3), 'paint', 'its next word, as the first is taken');
  const many = suggestRoofs(Array.from({ length: 90 }, (_, i) => ({ number: i + 1, title: 'Search' })));
  const row = [...many.values()];
  assert.equal(new Set(row.slice(0, 40)).size, 40);
  assert.ok(row.every((roof, i) => i === 0 || roof !== row[i - 1]));
  assert.deepEqual(many, suggestRoofs(Array.from({ length: 90 }, (_, i) => ({ number: i + 1, title: 'Search' }))));
});
