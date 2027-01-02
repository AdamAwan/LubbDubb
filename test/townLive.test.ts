import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { planOf } from '../web/src/town/plan.js';
import { standing } from '../web/src/town/IslandScene.js';
import { between, Crowd, type Walker } from '../web/src/town/live/crowd.js';
import { groundsOf } from '../web/src/town/live/grounds.js';
import { windowOn } from '../web/src/town/live/useShow.js';
import { yearTown } from './support/townFixtures.js';

// → docs/spec/robot-town.md#the-lively-town

(globalThis as { React?: typeof React }).React = React;

const seeded = (seed: number) => (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;

function crowdOf(town = yearTown(), before: Crowd | null = null): Crowd {
  const plan = planOf(town, false);
  const { grounds, ways, homes } = groundsOf(
    plan,
    plan.islands.map((each) => standing(each, town.cards, town.goals)),
  );
  return new Crowd(grounds, ways, homes, seeded(7), before);
}

/** How many ticks it may brush the margin kept round a thing. */
const GRAZE = 3;

const pairs = (walkers: readonly Walker[]): [Walker, Walker][] =>
  walkers.flatMap((one, i) => walkers.slice(i + 1).map((other): [Walker, Walker] => [one, other]));

test('for ten minutes no robot walks through another, through a building or into the sea', () => {
  const crowd = crowdOf();
  const visited = new Map(crowd.walkers.map(({ id, ground }) => [id, new Set([ground])]));
  const moved = new Map(crowd.walkers.map(({ id }) => [id, 0]));
  const faults: string[] = [];
  /** Those who have left home, which may be up against a wall. */
  const out = new Map<number, number>();
  let close = 0;
  for (let tick = 0; tick < 600 * 30; tick++) {
    const was = crowd.walkers.map(({ x, y }) => [x, y] as const);
    crowd.step(1 / 30);
    for (const [i, walker] of crowd.walkers.entries()) {
      visited.get(walker.id)?.add(walker.ground);
      const [x, y] = was[i] ?? [0, 0];
      const step = Math.hypot(walker.x - x, walker.y - y);
      moved.set(walker.id, (moved.get(walker.id) ?? 0) + step);
      if (step > 4) faults.push(`${walker.id} jumped ${step}`);
      const open = crowd.open(walker.ground, [walker.x, walker.y]);
      if (open) out.set(walker.id, 0);
      const astray = out.get(walker.id);
      if (open || astray === undefined || walker.way !== null) continue;
      out.set(walker.id, astray + 1);
      if (astray === GRAZE) faults.push(`${walker.id} left the open ground at ${tick}`);
    }
    for (const [one, other] of pairs(crowd.walkers)) if (between(one, other) < 0.85) close += 1;
  }
  assert.deepEqual(faults.slice(0, 5), []);
  assert.equal(close, 0, 'robots stand or pass too close');
  const still = [...moved].filter(([, far]) => far < 100).map(([id]) => id);
  assert.deepEqual(still, [], 'everyone gets about');
  const hidden = crowd.walkers.filter(
    ({ mood, ground, x, y }) => mood !== 'walk' && !crowd.inSight(ground, [x, y]),
  ).length;
  assert.ok(hidden <= 2, `${hidden} robots stand where nobody can see them`);
  assert.ok([...visited.values()].filter((grounds) => grounds.size > 1).length > 3, 'and some go visiting');
});

test('reading the town again leaves every robot where it had walked to', () => {
  const crowd = crowdOf();
  for (let tick = 0; tick < 60 * 30; tick++) crowd.step(1 / 30);
  const at = (each: Crowd) => each.walkers.map(({ id, ground, x, y }) => ({ id, ground, x, y }));
  assert.notDeepEqual(at(crowd), at(crowdOf()), 'they had walked');
  assert.deepEqual(at(crowdOf(yearTown(), crowd)), at(crowd));
});

test('the canvas covers what is in sight, stays one size and never leaves the town', () => {
  const [whole, screen] = [
    { width: 390, height: 2400 },
    { width: 390, height: 844 },
  ];
  for (const top of [0, 300, 900, 1556]) {
    const drawn = windowOn({ left: 0, top, width: 390, height: 844 }, whole, screen);
    assert.deepEqual([drawn.left, drawn.width, drawn.height], [0, 390, 1084]);
    assert.ok(drawn.top >= 0 && drawn.top + drawn.height <= whole.height, `in the town at ${top}`);
    assert.ok(drawn.top <= top && drawn.top + drawn.height >= top + 844, `covers the screen at ${top}`);
  }
  const small = { width: 800, height: 500 };
  assert.deepEqual(windowOn({ left: 0, top: 0, ...small }, small, { width: 1440, height: 1000 }), {
    left: 0,
    top: 0,
    ...small,
  });
});
