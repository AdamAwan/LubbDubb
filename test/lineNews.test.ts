import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { GoalLine, LineGoal, LineTrain } from '../web/src/view/goalLine.js';
import { finishedAgents, lineNews, parseLineLook, type LineLook } from '../web/src/view/lineNews.js';
import { greeting } from '../web/src/view/greeting.js';
import { goalLine } from '../web/src/view/goalLine.js';
import { buildViewModel } from '../web/src/view/viewModel.js';
import { withAsks } from './support/asks.js';

(globalThis as { React?: typeof React }).React = React;

const { Worker } = await import('../web/src/console/goalLineRobot.js');
const { Tower } = await import('../web/src/console/goalLineNews.js');
const { Visitor } = await import('../web/src/console/goalLineSupervisor.js');
const { Bench } = await import('../web/src/console/bench.js');
const { LineNewsContext } = await import('../web/src/console/lineNewsContext.js');
const { buildFixtureState } = await import('./support/cockpitFixtures.js');

// → docs/spec/needs-you.md#what-moved

const state = withAsks(buildFixtureState());
const LINE = goalLine(
  buildViewModel({
    state,
    now: Date.now(),
    connected: true,
    setup: null,
    selected: null,
    lastPulseAt: Date.now(),
    viewingPlan: null,
    viewingRetro: null,
    hatching: null,
    viewingScratchpad: null,
    selectedGoal: null,
    consolePanel: null,
    tab: 'needs',
  }),
);
const BASE = LINE.goals.find((g) => g.parts.length > 1)!;

const goal = (change: Partial<LineGoal>): LineGoal => ({
  ...BASE,
  parts: [],
  asks: [],
  working: [],
  jobs: [],
  ...change,
});
const line = (...goals: LineGoal[]): GoalLine => ({ goals, loose: [], waiting: new Map() });
const NOBODY: ReadonlySet<string> = new Set();
const seen = (at: number, agent = 'a'): LineLook => ({
  stands: { [BASE.key]: { agent, job: 'plan', at } },
  merged: {},
});
const out = (at: number, agent = 'a'): GoalLine => line(goal({ at, working: [agent], jobs: ['build'] }));

test('a first look plays nothing, and keeps what it saw', () => {
  const { moves, carried, look } = lineNews(out(3), null, NOBODY);
  assert.deepEqual([moves.size, carried.size], [0, 0]);
  assert.deepEqual(look.stands[BASE.key], { agent: 'a', job: 'build', at: 3 });
  assert.equal(lineNews(out(3), look, NOBODY).moves.size, 0, 'nor does the same line again');
});

test('a train further on than it was walks there; one that went back does not', () => {
  assert.deepEqual(lineNews(out(3), seen(1), NOBODY).moves.get(BASE.key), { agent: 'a', from: 1, to: 3, over: null });
  assert.equal(lineNews(out(1), seen(3), NOBODY).moves.size, 0);
});

test('only an agent that finished hands over, at the same station too', () => {
  const done = new Set(['a']);
  assert.deepEqual(lineNews(out(2, 'b'), seen(1), done).moves.get(BASE.key)?.over, { job: 'plan' });
  assert.deepEqual(lineNews(out(1, 'b'), seen(1), done).moves.get(BASE.key)?.over, { job: 'plan' });
  assert.equal(lineNews(out(2, 'b'), seen(1), NOBODY).moves.get(BASE.key)?.over, null, 'the goal moved all the same');
  assert.equal(lineNews(out(1, 'b'), seen(1), NOBODY).moves.size, 0);
  const agents = (['done', 'failed', 'killed', 'crashed', 'interrupted'] as const).map((status) => ({
    ...state.agents[0]!,
    id: status,
    status,
  }));
  assert.deepEqual([...finishedAgents(agents)], ['done']);
});

test('a train with nobody on it keeps its last agent for whoever comes next', () => {
  const { moves, look } = lineNews(line(goal({ at: 2 })), seen(1), NOBODY);
  assert.equal(moves.size, 0);
  assert.deepEqual(look.stands[BASE.key], seen(1).stands[BASE.key]);
});

test('a part merged since the last look is carried home once', () => {
  const part = (key: string, at: number): LineTrain => ({ ...BASE.parts[0]!, key, at });
  const now = line(goal({ at: 3, parts: [part('x', 4), part('y', 4), part('z', 2)] }));
  assert.equal(lineNews(now, seen(3), NOBODY).carried.size, 0, 'a goal not seen before has no news');
  const { carried, look } = lineNews(now, { stands: {}, merged: { [BASE.ref]: ['x'] } }, NOBODY);
  assert.deepEqual([...carried], ['y']);
  assert.equal(lineNews(now, look, NOBODY).carried.size, 0);
});

test('a look that cannot be read is no look', () => {
  for (const raw of [null, '', '{', '[]', '{}', '{"stands":{"a":1},"merged":{}}', '{"stands":{},"merged":{"a":1}}'])
    assert.equal(parseLineLook(raw), null, String(raw));
  assert.deepEqual(parseLineLook(JSON.stringify(seen(1))), seen(1));
});

const moved = { agent: 'b', from: 1, to: 2, over: { job: 'plan' as const } };
function worker(train: LineTrain): string {
  const value = { moves: new Map([[BASE.key, moved]]), carried: NOBODY, looking: true, opened: () => false };
  const robot = React.createElement(Worker, { train, y: 0, priority: false, now: 0, onAgent: () => {} });
  return renderToStaticMarkup(React.createElement(LineNewsContext.Provider, { value }, robot));
}

test('a robot that took over is drawn walking, with the one before it, and never when stopped on an ask', () => {
  const train = goal({ at: 2, working: ['b'], jobs: ['build'] });
  const html = worker(train);
  assert.ok(html.includes('cn-gl-takes-over') && html.includes('cn-gl-before') && html.includes('cn-gl-beret'));
  assert.ok(!html.includes('Thanks!'), 'nobody thanks for an ask that was never there');
  for (const still of [
    { ...train, at: 3 },
    { ...train, working: ['c'] },
    { ...train, asks: [state.asks[0]!] },
  ])
    assert.ok(!worker(still).includes('cn-gl-walks'));
});

test('a tower has a block for each part and fills the merged ones', () => {
  const html = renderToStaticMarkup(React.createElement(Tower, { built: { merged: 2, of: 7 }, fresh: 1, size: 8 }));
  assert.equal(html.match(/<rect class="cn-gl-brick[ "]/g)?.length, 2);
  assert.equal(html.match(/cn-gl-brick-new/g)?.length, 1);
  assert.equal(html.match(/cn-gl-brick-due/g)?.length, 5);
});

test('a supervisor is on the line only while it is awake', () => {
  const [first] = state.supervisor.supervisors;
  assert.ok(first !== undefined);
  const draw = (status: 'idle' | 'waking', split = false): string =>
    renderToStaticMarkup(
      React.createElement(Visitor, {
        goal: goal({ at: 3, label: 'A goal' }),
        y: 0,
        left: '50%',
        split,
        line: { ...first, status },
        onSupervisor: () => {},
      }),
    );
  assert.equal(draw('idle'), '', 'an old last word is not said again');
  assert.match(draw('waking'), /title="The supervisor is awake, thinking about A goal — open it"/);
  assert.ok(draw('waking').includes('cn-gl-boss-behind') && draw('waking', true).includes('cn-gl-boss-ahead'));
});

test('the bench seats the agents the cap has room for', () => {
  const bench = (free: number, paused = false): string =>
    renderToStaticMarkup(React.createElement(Bench, { out: 3, cap: 3 + free, paused }));
  const sat = (html: string): number => html.match(/<svg/g)?.length ?? 0;
  assert.deepEqual([sat(bench(4)), sat(bench(0)), sat(bench(-2)), sat(bench(20))], [4, 0, 0, 8]);
  assert.ok(bench(4).includes('4 free on the bench') && bench(0).includes('everyone is out'));
  assert.ok(bench(2, true).includes('cn-gl-nightcap') && !bench(2, true).includes('free'));
});

test('Home says all is calm only when it is', () => {
  const calm = { now: 0, connected: true, paused: false, asks: 0, urgent: 0, agents: 2, other: false };
  assert.deepEqual([greeting(calm).mood, greeting(calm).said], ['calm', '2 agents working, nothing needs you']);
  const moods = [{ other: true }, { asks: 3 }, { asks: 3, paused: true }, { asks: 3, paused: true, connected: false }];
  assert.deepEqual(
    moods.map((m) => greeting({ ...calm, ...m }).mood),
    ['look', 'busy', 'asleep', 'lost'],
  );
  const said = (asks: number, urgent: number): string => greeting({ ...calm, asks, urgent }).said;
  assert.deepEqual(
    [said(3, 0), said(3, 1), said(3, 2), said(3, 3), said(1, 1)],
    ['Nothing urgent', '1 of them is urgent', '2 of them are urgent', 'All of them are urgent', 'It is urgent'],
  );
});
