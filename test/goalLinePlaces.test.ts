import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildViewModel, type CockpitView } from '../web/src/view/viewModel.js';
import type { CockpitActions } from '../web/src/cockpit/actions.js';
import type { PetView } from '../web/src/types.js';
import { LINE_STATIONS, LINE_WATCH, goalLine, lightStands, type LineGoal } from '../web/src/view/goalLine.js';
import { releaseWatches } from '../web/src/view/releaseWatch.js';
import { platformPet } from '../web/src/pets/company.js';
import { withAsks } from './support/asks.js';
import { decode } from './support/html.js';

(globalThis as { React?: typeof React }).React = React;

const { buildFixtureState } = await import('./support/cockpitFixtures.js');
const { RefLinks } = await import('../web/src/components/refs.js');
const { NeedsYouPage } = await import('../web/src/console/NeedsYouPage.js');

type State = CockpitView['state'];
type Window = State['goalWatchWindows'][number];

const GOAL = 'issue:376';

function view(mutate: (state: State) => void = () => {}): CockpitView {
  const state = withAsks(buildFixtureState());
  mutate(state);
  return buildViewModel({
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
  });
}

const actions = new Proxy({}, { get: () => () => undefined }) as CockpitActions;
const render = (v: CockpitView): string =>
  decode(
    renderToStaticMarkup(
      createElement(RefLinks, {
        refUrls: v.state.refUrls,
        openGoal: () => undefined,
        hasGoal: () => true,
        openPr: () => undefined,
        hasPr: () => true,
        children: createElement(NeedsYouPage, { view: v, actions }),
      }),
    ),
  );

function openWindow(state: State): Window {
  const window = state.goalWatchWindows.find((w) => w.settledAt === null);
  assert.ok(window !== undefined, 'the fixture world has an open watch window');
  return window;
}

/** The fixture's open window moved onto a goal that is on the line. */
const watched =
  (change: Partial<Window> = {}) =>
  (state: State): void => {
    state.goalWatchWindows = [{ ...openWindow(state), goalRef: GOAL, ...change }];
  };

function regress(window: Window): Window['checks'] {
  return window.checks.map((c, i) =>
    i === 0 && c.reading !== null ? { ...c, reading: { ...c.reading, verdict: 'regressed' as const } } : c,
  );
}

function onLine(v: CockpitView): LineGoal {
  const goal = goalLine(v).goals.find((g) => g.ref === GOAL);
  assert.ok(goal !== undefined, `${GOAL} is on the line`);
  return goal;
}

test('a goal’s release is watched only while a window with checks is open on a watched environment', () => {
  assert.ok(onLine(view(watched())).releaseWatch !== null, 'an open window');
  assert.equal(onLine(view()).releaseWatch, null, 'no window of its own');
  assert.equal(onLine(view(watched({ settledAt: new Date().toISOString() }))).releaseWatch, null, 'settled');
  assert.equal(onLine(view(watched({ checks: [] }))).releaseWatch, null, 'nothing to read');
  assert.equal(onLine(view(watched({ environment: 'preview' }))).releaseWatch, null, 'not a watched environment');
});

test('a release watch says where, until when, and what it has read, and any regression is the whole answer', () => {
  const calm = onLine(view(watched({ settlesAt: '2026-03-05T12:30:00' }))).releaseWatch;
  assert.equal(calm?.reading, 'clean');
  assert.match(
    calm?.said[0] ?? '',
    /^Watching the release on staging until Thu,? 5 Mar.* 12:30, 2 checks — clean so far$/,
  );

  const state = buildFixtureState();
  const window = openWindow(state);
  const unread = window.checks.map((c) => ({ ...c, reading: null }));
  const both = releaseWatches(
    {
      config: state.config,
      goalWatchWindows: [
        { ...window, checks: regress(window) },
        { ...window, checks: unread },
      ],
    },
    Date.now(),
  ).get(window.goalRef);
  assert.equal(both?.reading, 'regressed', 'a second window does not hide the first’s regression');
  assert.ok(both.said[0]?.endsWith(`regressed: ${window.checks[0]?.title ?? ''}`), 'the check is named');
  assert.ok(both.said[1]?.endsWith('not every check has a reading yet'), 'unread is never said to be clean');
});

test('the lighthouse takes the plain dot’s place at Watch, and never anything else’s', () => {
  const ask = onLine(view()).asks[0];
  assert.ok(ask !== undefined, 'the fixture goal holds an ask');
  const plain: LineGoal = { ...onLine(view(watched())), at: LINE_WATCH, asks: [], working: [], state: 'waiting' };
  assert.equal(lightStands(plain), 'alone');
  assert.equal(lightStands({ ...plain, asks: [ask] }), 'beside', 'an ask');
  assert.equal(lightStands({ ...plain, working: ['agent-a1'] }), 'beside', 'a worker');
  assert.equal(lightStands({ ...plain, state: 'watching' }), 'beside', 'the eye');
  assert.equal(lightStands({ ...plain, snoozed: { until: null } }), 'beside', 'the sleeping mark');
  assert.equal(lightStands({ ...plain, at: LINE_WATCH - 1 }), 'ahead');
  assert.equal(lightStands({ ...plain, releaseWatch: null }), null);
});

test('a lighthouse ahead of its train colours no track and says where the goal is', () => {
  const v = view(watched());
  const html = render(v);
  assert.equal(html.split('class="cn-gl-light ').length - 1, 1, 'one goal is watched, so one lighthouse');
  const { at } = onLine(v);
  assert.ok(at < LINE_WATCH);
  assert.ok(html.includes(`The goal itself is at ${LINE_STATIONS[at] ?? ''}`));
  const runs = (page: string): string[] =>
    (page.match(/class="cn-gl-run [^>]*>/g) ?? []).map((run) => run.replace(/,[\d.]+/g, ''));
  assert.deepEqual(runs(html), runs(render(view((state) => void (state.goalWatchWindows = [])))));
});

test('a regressed watch is drawn apart from a calm one', () => {
  assert.ok(!render(view(watched())).includes('cn-gl-light-regressed'));
  assert.ok(render(view(watched())).includes('cn-gl-light-clean'));
  const red = render(view((state) => watched({ checks: regress(openWindow(state)) })(state)));
  assert.ok(red.includes('cn-gl-light-regressed'));
  assert.match(red, /title="Watching the release[^"]*regressed: /);
});

test('the lighthouse measures its watch: the share of checks clean and the share of its time gone', () => {
  const state = buildFixtureState();
  const window = openWindow(state);
  const now = Date.parse('2026-03-05T12:00:00Z');
  const at = (hours: number): string => new Date(now + hours * 3_600_000).toISOString();
  const read = (...windows: Partial<Window>[]) => {
    const goalWatchWindows = windows.map((w) => ({ ...window, openedAt: at(-12), settlesAt: at(36), ...w }));
    const watch = releaseWatches({ config: state.config, goalWatchWindows }, now).get(window.goalRef);
    assert.ok(watch !== undefined);
    return watch;
  };
  const unread = (from: number): Window['checks'] =>
    window.checks.map((c, i) => (i >= from ? { ...c, reading: null } : c));

  const calm = read({});
  assert.deepEqual([calm.clean, calm.passed, calm.short], [1, 0.25, 'release clean so far · 36h left']);
  const half = read({ checks: unread(1) });
  assert.deepEqual(
    [half.reading, half.clean, half.short],
    ['not read', 0.5, 'release: 1 of 2 checks clean · 36h left'],
  );
  const none = read({ checks: unread(0) });
  assert.deepEqual([none.clean, none.short], [0, 'release not read yet · 36h left']);
  assert.equal(read({ checks: regress(window) }).short, 'release regressed · 36h left');
  const over = read({ settlesAt: at(-1) });
  assert.deepEqual([over.passed, over.short], [1, 'release clean so far · due to end'], 'over, and not settled yet');
  const two = read({ settlesAt: at(1) }, { settlesAt: at(12), checks: unread(0) });
  assert.deepEqual([two.reading, two.clean, two.passed], ['not read', 0.5, 0.5], 'the worst, and the last to end');
});

test('the lamp is unlit with no beam until a check reads clean', () => {
  const dark = render(
    view((state) => watched({ checks: openWindow(state).checks.map((c) => ({ ...c, reading: null })) })(state)),
  );
  assert.ok(dark.includes('cn-gl-light-unread') && !dark.includes('cn-gl-beam'));
  assert.ok(render(view(watched())).includes('cn-gl-beam'));
});

test('a finished goal stays last on the line while its release is watched, and leaves when the watch ends', () => {
  const DONE = 'issue:398';
  const quiet = (state: State): void =>
    void (state.asks = state.asks.filter((a) => a.goalRef !== DONE && a.originRef !== DONE));
  const open = view(quiet);
  const goals = goalLine(open).goals;
  const done = goals.find((g) => g.ref === DONE);
  assert.ok(done !== undefined, 'delivered, with no ask, pull request or agent');
  assert.deepEqual([done.resting, done.idle, done.held], [true, false, []], 'not waiting on anything');
  const beside = goals.filter((g) => g.module === done.module && g.feature?.number === done.feature?.number);
  assert.ok(beside.slice(beside.indexOf(done)).every((g) => g.resting || g.snoozed !== null));
  assert.ok(render(open).includes(done.releaseWatch?.short ?? 'no watch'));

  const settled = view((state) => {
    quiet(state);
    openWindow(state).settledAt = new Date().toISOString();
  });
  assert.ok(!goalLine(settled).goals.some((g) => g.ref === DONE));

  const closed = view((state) => {
    quiet(state);
    const issue = state.world.issues.find((i) => i.number === 398);
    assert.ok(issue !== undefined);
    state.world.issues = state.world.issues.filter((i) => i !== issue);
    state.retainedRuns = [{ ...issue, state: 'closed', pickup: { ...issue.pickup, status: 'retained' } }];
  });
  const kept = goalLine(closed).goals.find((g) => g.ref === DONE);
  assert.equal(kept?.resting, true, 'closed in the tracker and still watched');
});

test('the pet on the platform is one out of its shell: put out first, then named, then the last opened', () => {
  const { pets } = buildFixtureState();
  const [base] = pets?.pets ?? [];
  assert.ok(pets !== null && base !== undefined);
  const pet = (id: string, over: Partial<PetView>): PetView => ({ ...base, id, name: null, placed: false, ...over });
  const pick = (...list: PetView[]): string | null => platformPet({ ...pets, pets: list })?.id ?? null;
  const old = pet('old', { openedAt: '2026-01-01T00:00:00.000Z' });
  const fresh = pet('fresh', { openedAt: '2026-02-01T00:00:00.000Z' });
  assert.equal(pick(old, fresh), 'fresh');
  assert.equal(pick(fresh, old), 'fresh', 'whatever order they come in');
  assert.equal(pick({ ...old, name: 'Bramble' }, fresh), 'old');
  assert.equal(pick({ ...old, name: 'Bramble' }, { ...fresh, placed: true }), 'fresh');
  assert.equal(pick(old, { ...fresh, placed: true, openedAt: null }), 'old', 'an egg is not a pet yet');
  assert.equal(pick(old, { ...fresh, placed: true, dissolvedAt: '2026-02-02T00:00:00.000Z' }), 'old', 'blended');
  assert.equal(pick({ ...old, openedAt: null }), null);
  assert.equal(platformPet(null), null);
});

test('the pet is awake only while an ask is waiting, and with no hatched pet there is no platform', () => {
  const awake = render(view());
  assert.ok(awake.includes('cn-gl-perch-awake') && !awake.includes('cn-gl-perch-zs'));
  const asleep = render(view((state) => void (state.asks = [])));
  assert.ok(asleep.includes('class="cn-gl-perch"') && asleep.includes('cn-gl-perch-zs'));
  assert.ok(asleep.includes('asleep: no ask is waiting'));
  const none = render(view((state) => void (state.pets = null)));
  assert.ok(!none.includes('cn-gl-perch'), 'pets off or hidden');
  const eggs = view((state) => {
    if (state.pets !== null) state.pets.pets = state.pets.pets.map((p) => ({ ...p, openedAt: null }));
  });
  assert.ok(!render(eggs).includes('cn-gl-perch'), 'only eggs');
});
