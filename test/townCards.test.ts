import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendCard } from '../src/town/cards.js';
import type { CardFront, TownFacts } from '../src/types.js';
import { DAY, HOUR, TownWorld } from './support/townWorld.js';

type Case = Parameters<typeof sendCard>[0];

const PIP = { name: 'Pip', trade: 'builder', outfit: 'hard-hat' } as const;
const DORIS = { name: 'Doris', trade: 'tester', outfit: 'lab-goggles' } as const;
const START = Date.parse('2026-03-02T12:00:00.000Z');
const after = (ms: number): string => new Date(START + ms).toISOString();
const noon = new Date(2026, 2, 2, 12).toISOString();
const night = new Date(2026, 2, 2, 3).toISOString();

function card(facts: Partial<TownFacts>, over: Partial<Case> = {}) {
  return sendCard({
    number: 7,
    finishedAt: after(3 * DAY),
    facts: {
      parts: 2,
      priority: false,
      ciFailures: 0,
      sentBack: 0,
      questions: 1,
      foundCause: false,
      agentDied: false,
      startedAt: after(0),
      ...facts,
    },
    allMerged: false,
    before: false,
    lastFloor: null,
    setOff: [noon],
    crew: [PIP, DORIS],
    ...over,
  });
}

test('each front is sent for what is true of the goal, the rarest first', () => {
  const sent: [CardFront, string | null, ReturnType<typeof card>][] = [
    ['grand-opening', null, card({ foundCause: true }, { lastFloor: 4 })],
    ['found-bug', null, card({ foundCause: true, sentBack: 2 })],
    ['match', '3 – 2', card({ sentBack: 2, agentDied: true })],
    ['ghost', null, card({ agentDied: true, ciFailures: 3 })],
    ['wish-dry', '3', card({ ciFailures: 3, questions: 9 })],
    ['twenty-questions', '9', card({ questions: 9, priority: true })],
    ['full-speed', null, card({ priority: true, parts: 4 }, { allMerged: true })],
    ['all-parts', '4', card({ parts: 4 }, { allMerged: true, setOff: [night] })],
    ['night-shift', null, card({}, { setOff: [noon, night], finishedAt: after(HOUR) })],
    ['express', null, card({ parts: 1, questions: 0 }, { finishedAt: after(5 * HOUR) })],
    ['long-haul', null, card({ parts: 1, questions: 0 }, { finishedAt: after(20 * DAY) })],
    ['hole-in-one', null, card({ parts: 1, questions: 0 })],
    ['no-questions', null, card({ questions: 0 })],
    ['small-mighty', null, card({ parts: 1 })],
    ['greetings', null, card({ parts: 4 })],
  ];
  for (const [front, score, got] of sent) assert.deepEqual([got?.front, got?.score], [front, score]);
});

test('a goal from before the town sends a card only for what was written down', () => {
  const before = { before: true, lastFloor: 3, setOff: [night] };
  assert.equal(card({ startedAt: null, parts: 1, questions: 0 }, before), null);
  assert.equal(card({ startedAt: null, sentBack: 1 }, before)?.front, 'match');
});

test('nobody worked on it, so nobody writes', () => {
  assert.equal(card({ sentBack: 1 }, { crew: [] }), null);
});

test('the note fits the card, names only its crew and ends with one of them', () => {
  const crew = [PIP, DORIS, { name: 'Clementine of the Sea', trade: 'planner', outfit: 'artist' } as const];
  const facts: Partial<TownFacts>[] = [
    { foundCause: true, sentBack: 12 },
    { sentBack: 11 },
    { agentDied: true, ciFailures: 12 },
    { ciFailures: 12 },
    { questions: 12 },
    { priority: true },
    { parts: 12 },
    { parts: 1, questions: 0 },
    { questions: 0 },
    { parts: 1 },
    {},
  ];
  for (const fact of facts)
    for (let number = 1; number <= 60; number++) {
      const lines = card(fact, { number, crew, allMerged: fact.parts === 12 })?.lines ?? [];
      assert.ok(lines.length >= 4 && lines.length <= 9, lines.join(' / '));
      assert.ok(
        lines.slice(0, -1).every((line) => line.length <= 28),
        lines.join(' / '),
      );
      assert.ok(
        crew.some(({ name }) => lines.at(-1)?.endsWith(`, ${name}`)),
        lines.join(' / '),
      );
    }
});

test('a card is kept as it was sent: a new name and a new hat do not rewrite it', () => {
  const world = new TownWorld();
  world.town.scan();
  world.start(1);
  const task = world.work('issue:1');
  world.town.scan();
  world.wait(2 * HOUR).done(task);
  world.store.sendBacks.record({ goal: 1, kind: 'review_changes', ref: 'pr:9', detail: 'again' });
  world.close(1);
  world.town.scan();
  const [sent] = world.view().cards;
  assert.equal(sent?.front, 'match');
  assert.equal(sent?.street, 'Town Square');
  assert.equal(sent?.roof, null);
  assert.deepEqual(sent?.crew, [{ name: 'Sprocket', trade: 'builder', outfit: 'hard-hat' }]);
  world.town.buy('outfit', 'miner');
  world.town.editRobot(1, { name: 'Bob', outfit: 'miner' });
  world.store.sendBacks.record({ goal: 1, kind: 'review_changes', ref: 'pr:10', detail: 'again' });
  world.town.scan();
  assert.deepEqual(world.view().cards, [sent]);
});

test('the goal that tops out its building opens it', () => {
  const world = new TownWorld();
  world.town.scan();
  world.start(1, { feature: 50 });
  world.start(2, { feature: 50 });
  for (const number of [1, 2]) {
    const task = world.work(`issue:${String(number)}`);
    world.town.scan();
    world.wait(HOUR).done(task);
    world.close(number);
    world.town.scan();
  }
  const cards = world.view().cards.map((sent) => [sent.goal, sent.front, sent.street]);
  assert.deepEqual(cards[0], [2, 'grand-opening', 'Feature 50']);
  assert.notEqual(cards[1]?.[1], 'grand-opening');
});
