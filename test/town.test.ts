import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOWN_RULES, TOY_SETS } from '../src/town/catalogue.js';
import { DAY, HOUR, TownWorld } from './support/townWorld.js';

const refused = (answer: { ok: boolean; error?: string }, words: RegExp): void => {
  assert.equal(answer.ok, false);
  assert.match((answer as { error: string }).error, words);
};

test('founding records what is already finished for nothing, and gives the gift', () => {
  const world = new TownWorld();
  for (const n of [1, 2, 3]) world.finish(n);
  world.wait(HOUR);
  world.town.scan();
  const view = world.view();
  assert.equal(view.goals, 3);
  assert.equal(view.cogs, 100);
  assert.equal(view.freeGoes, 0);
  assert.equal(view.picks.length, 0, 'every old goal is picked for');
  assert.ok(world.store.town.things().every((thing) => thing.by === 'town'));
  assert.deepEqual(world.town.glance()?.paid, {}, 'none of them was paid');
});

test('a finished goal pays ten, two for each part and never over twenty, and a free go', () => {
  const world = new TownWorld();
  world.town.scan();
  world.finish(1, { parts: 1 });
  world.finish(2, { parts: 3 });
  world.finish(3, { parts: 9 });
  world.finish(4);
  world.town.scan();
  assert.deepEqual(world.town.glance()?.paid, {
    'issue:1': { cogs: 12, freeGo: true },
    'issue:2': { cogs: 16, freeGo: true },
    'issue:3': { cogs: 20, freeGo: true },
    'issue:4': { cogs: 12, freeGo: true },
  });
  assert.equal(world.view().cogs, 160);
  assert.equal(world.view().freeGoes, 4);
});

test('a goal pays once, however often the town looks and if it is reopened', () => {
  const world = new TownWorld();
  world.town.scan();
  world.finish(1, { feature: 50 });
  world.town.scan();
  world.town.scan();
  assert.equal(world.view().cogs, 112);
  assert.equal(world.view().islands[0]?.buildings[0]?.floors[0]?.reopened, false);
  world.reopen(1);
  world.town.scan();
  assert.equal(world.view().islands[0]?.buildings[0]?.floors[0]?.reopened, true);
  world.wait(HOUR).close(1);
  world.town.scan();
  assert.equal(world.view().cogs, 112);
  assert.equal(world.view().goals, 1);
});

test('only a goal closed and judged done is finished', () => {
  const world = new TownWorld();
  world.town.scan();
  world.start(1);
  world.start(2);
  world.start(3);
  world.close(2, null);
  world.close(3, 'more_work');
  world.town.scan();
  assert.equal(world.view().goals, 0);
});

test('the paid list holds the newest twenty', () => {
  const world = new TownWorld();
  world.town.scan();
  for (let n = 1; n <= 23; n++) world.finish(n);
  world.town.scan();
  const paid = Object.keys(world.town.glance()?.paid ?? {});
  assert.equal(paid.length, 20);
  assert.ok(paid.includes('issue:23') && !paid.includes('issue:3'));
});

test('a town switched off does nothing and answers nothing', () => {
  const world = new TownWorld({ enabled: false });
  world.finish(1);
  world.town.scan();
  assert.equal(world.store.town.foundedAt(), null);
  assert.equal(world.town.glance(), null);
  refused(world.town.view(), /switched off/);
  refused(world.town.toy(), /switched off/);
});

test('outfits and themes are bought once, and only with enough cogs', () => {
  const world = new TownWorld();
  world.town.scan();
  assert.deepEqual(world.town.buy('outfit', 'miner'), { ok: true });
  refused(world.town.buy('outfit', 'miner'), /already own/);
  refused(world.town.buy('outfit', 'hard-hat'), /already own/);
  refused(world.town.buy('theme', 'moon'), /costs 300 cogs and you have 65/);
  refused(world.town.buy('theme', 'nowhere'), /no theme/);
  assert.equal(world.view().cogs, 65);
});

test('a theme goes on an island once it is owned', () => {
  const world = new TownWorld();
  world.town.scan();
  refused(world.town.setTheme('square', 'circuit'), /do not own/);
  refused(world.town.setTheme('module:none', 'seaside'), /no island/);
  for (let n = 1; n <= 13; n++) world.finish(n);
  world.town.scan();
  assert.deepEqual(world.town.buy('theme', 'circuit'), { ok: true });
  assert.deepEqual(world.town.setTheme('square', 'circuit'), { ok: true });
  assert.equal(world.view().islands[0]?.theme, 'circuit');
});

test('the toy machine takes free goes first and never gives the same toy twice', () => {
  const world = new TownWorld({ pick: (count) => count - 1 });
  world.town.scan();
  world.finish(1);
  world.town.scan();
  assert.ok(world.town.toy().ok);
  assert.deepEqual([world.view().cogs, world.view().freeGoes], [112, 0]);
  for (let go = 0; go < 11; go++) assert.ok(world.town.toy().ok);
  assert.equal(world.view().cogs, 2);
  refused(world.town.toy(), /costs 10 cogs and you have 2/);
  const { owned, set } = world.view().shop.toys;
  assert.equal(new Set(owned.map((toy) => toy.id)).size, 12);
  assert.deepEqual(set, { number: 1, name: 'Seaside', left: 8, of: 20 });
});

test('a set is finished before the next starts, and with all of them out a free go is ten cogs', () => {
  const world = new TownWorld();
  world.town.scan();
  const all = TOY_SETS.reduce((sum, set) => sum + Object.keys(set.toys).length, 0);
  for (let n = 1; n <= all + 2; n++) world.finish(n);
  world.town.scan();
  for (let go = 0; go < 20; go++) world.town.toy();
  assert.equal(world.view().shop.toys.set?.number, 2);
  const before = world.view().cogs;
  for (let go = 20; go < all; go++) assert.ok(world.town.toy().ok);
  assert.equal(world.view().shop.toys.set, null);
  assert.equal(world.view().freeGoes, 0);
  assert.equal(world.view().cogs, before + 2 * TOWN_RULES.toyCogs);
  refused(world.town.toy(), /Every toy/);
  world.finish(900);
  world.town.scan();
  assert.equal(world.view().cogs, before + 3 * TOWN_RULES.toyCogs + 12);
});

test('a goal with no feature offers three things, and takes the one picked', () => {
  const world = new TownWorld();
  world.town.scan();
  world.finish(1, { title: 'Send the email twice' });
  world.finish(2, { title: 'Nothing much' });
  world.town.scan();
  const [first] = world.view().picks;
  assert.deepEqual(
    first?.offers.map((offer) => offer.why),
    ['new', 'new', 'mark'],
    'nothing to grow yet',
  );
  assert.equal(first?.offers[2]?.thing, 'postbox');
  refused(world.town.pick(1, 'moon'), /not one of the things/);
  refused(world.town.pick(99, 'pond'), /not in the town/);
  const thing = first!.offers[0]!.thing;
  assert.deepEqual(world.town.pick(1, thing), { ok: true });
  refused(world.town.pick(1, thing), /already been picked/);
  assert.deepEqual(
    world.view().picks[0]?.offers.map((offer) => offer.why),
    ['new', 'grow', 'mark'],
  );
  assert.equal(world.view().islands[0]?.places[0]?.thing, thing);
  assert.equal(world.store.town.things()[0]?.by, 'you');
});

test('after a day LubbDubb picks', () => {
  const world = new TownWorld();
  world.town.scan();
  world.finish(1);
  world.town.scan();
  world.wait(23 * HOUR).town.scan();
  assert.equal(world.view().picks.length, 1);
  world.wait(2 * HOUR).town.scan();
  assert.equal(world.view().picks.length, 0);
  assert.equal(world.store.town.things()[0]?.by, 'town');
});

test('a hundred old goals make about a dozen places', () => {
  const world = new TownWorld();
  for (let n = 1; n <= 100; n++) world.finish(n);
  world.wait(DAY).town.scan();
  const places = world.view().islands[0]?.places ?? [];
  assert.ok(places.length >= 8 && places.length <= 16, String(places.length));
  assert.equal(
    places.reduce((sum, place) => sum + place.goals.length, 0),
    100,
  );
});

test('a feature is a building: finished goals are floors and open ones are planned', () => {
  const world = new TownWorld();
  world.town.scan();
  world.finish(1, { feature: 50, parts: 4 });
  world.start(2, { feature: 50 });
  world.town.scan();
  const [building] = world.view().islands[0]?.buildings ?? [];
  assert.equal(building?.feature, 50);
  assert.equal(building?.title, 'Feature 50');
  assert.equal(building?.finished, false);
  assert.deepEqual(
    building?.floors.map((floor) => [floor.goal, floor.built, floor.windows]),
    [
      [1, true, 4],
      [2, false, 1],
    ],
  );
  assert.equal(world.view().picks.length, 0);
  refused(world.town.pick(1, 'pond'), /a floor of its feature/);
  refused(world.town.setRoof(51, 'crown'), /no building/);
  refused(world.town.setRoof(50, 'hat'), /no roof/);
  assert.deepEqual(world.town.setRoof(50, 'crown'), { ok: true });
  const after = world.view().islands[0]?.buildings[0];
  assert.deepEqual([after?.roof, after?.roofChosen, after?.suggested], ['crown', true, building?.roof]);
});

test('a goal no supervisor had is a floor where its ticket has a parent known to be a Feature', () => {
  const world = new TownWorld();
  world.town.scan();
  world.finish(1, { feature: 50, asked: false });
  world.town.scan();
  assert.equal(world.view().islands[0]?.buildings.length, 0, 'nothing says what #50 is');
  world.start(2, { feature: 50, asked: false });
  assert.deepEqual(
    world.view().islands[0]?.buildings[0]?.floors.map((floor) => floor.goal),
    [1, 2],
  );
});

test('a module is an island, and with modules off all of it is on the square', () => {
  for (const modules of [true, false]) {
    const world = new TownWorld({ modules });
    world.town.scan();
    const { module } = world.store.modules.upsert('Checkout', 'docs/checkout.md');
    world.store.modules.setModuleOf(50, module.id);
    world.store.modules.setGoalModuleOf(2, 'Search');
    world.finish(1, { feature: 50 });
    world.finish(2);
    world.finish(3);
    world.town.scan();
    const islands = world.view().islands.map((island) => [island.id, island.goals, island.keeper]);
    const apart = [
      ['square', 1, null],
      ['module:Checkout', 1, 'away'],
      ['module:Search', 1, 'away'],
    ];
    assert.deepEqual(islands, modules ? apart : [['square', 3, null]]);
  }
});

test('a keeper is awake while its supervisor runs, and asking while a question waits on you', () => {
  const world = new TownWorld();
  world.town.scan();
  const { module } = world.store.modules.upsert('Checkout', 'docs/checkout.md');
  const keeper = () => world.view().islands[1]?.keeper;
  assert.equal(keeper(), 'away');
  world.store.supervisor.ensure(-module.id);
  assert.equal(keeper(), 'asleep');
  world.store.supervisor.setStatus(-module.id, 'waking');
  assert.equal(keeper(), 'awake');
  world.store.escalations.createEscalation({
    type: 'answer_question',
    prompt: 'Which way?',
    agentId: null,
    taskId: null,
    context: { originRef: 'issue:50', module: -module.id },
  });
  assert.equal(keeper(), 'asking');
});
