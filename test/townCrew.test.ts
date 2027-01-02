import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crewSize, nextRobot } from '../src/town/crew.js';
import { DAY, HOUR, TownWorld } from './support/townWorld.js';

const refused = (answer: { ok: boolean; error?: string }, words: RegExp): void => {
  assert.equal(answer.ok, false);
  assert.match((answer as { error: string }).error, words);
};

test('the crew starts at six, grows by one for every five goals and stops at 24', () => {
  assert.deepEqual(
    [0, 4, 5, 89, 90, 500].map((goals) => crewSize(goals)),
    [6, 6, 7, 23, 24, 24],
  );
  const world = new TownWorld();
  world.town.scan();
  assert.deepEqual(
    world.view().crew.map((robot) => robot.trade),
    ['builder', 'planner', 'reviewer', 'tester', 'investigator', 'builder'],
  );
  for (let n = 1; n <= 5; n++) world.finish(n);
  assert.equal(world.view().nextRobotIn, 5);
  world.town.scan();
  assert.equal(world.view().crew.length, 7);
  assert.equal(new Set(world.view().crew.map((robot) => robot.name)).size, 7);
});

test('every robot that can ever move in has its own name', () => {
  const crew: ReturnType<typeof nextRobot>[] = [];
  while (crew.length < 24) crew.push(nextRobot(crew, ''));
  assert.equal(new Set(crew.map((robot) => robot.name)).size, 24);
});

test('a running task gets the longest rested robot of its trade, once, until it ends', () => {
  const world = new TownWorld();
  world.town.scan();
  world.start(1);
  const first = world.work('issue:1:part:a');
  world.town.scan();
  world.town.scan();
  assert.deepEqual(world.town.glance()?.out, {
    [first]: { name: 'Sprocket', trade: 'builder', outfit: 'hard-hat' },
  });
  world.wait(HOUR).done(first);
  const second = world.work('issue:1:part:b');
  world.town.scan();
  assert.deepEqual(Object.keys(world.town.glance()?.out ?? {}), [second]);
  assert.equal(world.town.glance()?.out[second]?.name, 'Frank', 'Sprocket has only just come back');
  const sprocket = world.view().crew.find((robot) => robot.name === 'Sprocket');
  assert.equal(sprocket?.out, null);
  assert.deepEqual(
    sprocket?.goals.map((goal) => goal.goal),
    [1],
  );
});

test('with its trade all out a job takes anyone free, and past the crew nobody goes', () => {
  const world = new TownWorld();
  world.town.scan();
  world.start(1);
  const tasks = Array.from({ length: 8 }, (_, i) => world.work(`issue:1:part:p${String(i)}`));
  world.town.scan();
  const out = world.town.glance()?.out ?? {};
  assert.equal(Object.keys(out).length, 6);
  assert.ok(Object.values(out).every((robot) => robot.trade === 'builder'));
  assert.ok(tasks.slice(6).every((id) => out[id] === undefined));
  assert.ok(world.town.glance()?.crew.every((robot) => robot.out));
});

test('a requeued job keeps the trade of the work it redoes, and work on a feature sends nobody', () => {
  const world = new TownWorld();
  world.town.scan();
  world.start(1);
  const job = world.store.jobs.createJob({ title: 'Again', prompt: '', kind: 'code', originRef: 'issue:1:plan' });
  const task = world.work(`job:${job.id}`);
  world.store.supervisor.ensure(50);
  world.store.features.mark(50);
  world.work('issue:50');
  world.town.scan();
  assert.deepEqual(Object.keys(world.town.glance()?.out ?? {}), [task]);
  assert.equal(world.town.glance()?.out[task]?.trade, 'planner');
});

test('at founding the crew has the past it would have had', () => {
  const world = new TownWorld();
  for (let n = 1; n <= 12; n++) world.finish(n);
  world.wait(DAY).town.scan();
  const { crew } = world.view();
  assert.equal(crew.length, 8);
  assert.equal(
    crew.reduce((sum, robot) => sum + robot.goals.length, 0),
    12,
  );
  assert.ok(crew.every((robot) => robot.out === null));
});

test('a robot is renamed and dressed, within its trade and what you own', () => {
  const world = new TownWorld();
  world.town.scan();
  const [sprocket, pip] = world.view().crew;
  assert.deepEqual(world.town.editRobot(sprocket!.id, { name: '  Bob  ' }), { ok: true });
  assert.equal(world.view().crew[0]?.name, 'Bob');
  refused(world.town.editRobot(pip!.id, { name: 'bob' }), /already has that name/);
  refused(world.town.editRobot(pip!.id, { name: ' ' }), /1 to 20/);
  refused(world.town.editRobot(pip!.id, { name: 'x'.repeat(21) }), /1 to 20/);
  refused(world.town.editRobot(pip!.id, {}), /name or an outfit/);
  refused(world.town.editRobot(999, { name: 'Zed' }), /no robot/);
  refused(world.town.editRobot(sprocket!.id, { outfit: 'miner' }), /do not own/);
  refused(world.town.editRobot(sprocket!.id, { outfit: 'artist' }), /for a planner/);
  refused(world.town.editRobot(sprocket!.id, { name: 'Half', outfit: 'artist' }), /for a planner/);
  assert.equal(world.view().crew[0]?.name, 'Bob', 'a refused edit changes nothing');
  world.town.buy('outfit', 'miner');
  assert.deepEqual(world.town.editRobot(sprocket!.id, { outfit: 'miner' }), { ok: true });
  assert.equal(world.view().crew[0]?.outfit, 'miner');
});
