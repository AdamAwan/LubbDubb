import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CockpitActions } from '../web/src/cockpit/actions.js';
import type { TownGlance } from '../web/src/types.js';
import { buildViewModel } from '../web/src/view/viewModel.js';
import {
  clearTop,
  closedGoals,
  earnedBy,
  newlyClosed,
  parseLook,
  SETTLE_MS,
  UNWATCHED,
  watchQueue,
  type ClosedGoal,
  type LastLook,
} from '../web/src/view/celebrate.js';
import { withAsks } from './support/asks.js';
import { decode } from './support/html.js';
import { repoText } from './support/paths.js';

(globalThis as { React?: typeof React }).React = React;

const { buildFixtureState } = await import('./support/cockpitFixtures.js');
const { RefLinks } = await import('../web/src/components/refs.js');
const { ClosedNote, ZeroNote } = await import('../web/src/console/celebrations.js');
const { NeedsYouPage } = await import('../web/src/console/NeedsYouPage.js');

type Run = ReturnType<typeof buildFixtureState>['retainedRuns'][number];

const NOW = Date.parse('2030-01-10T12:00:00.000Z');
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();
const goal = (n: number, minutes: number): ClosedGoal => ({
  ref: `issue:${String(n)}`,
  title: `Goal ${String(n)}`,
  closedAt: ago(minutes),
});
const look = (minutes: number, ...known: string[]): LastLook => ({ at: ago(minutes), known });

function retained(change: Partial<Run>): ClosedGoal[] {
  const [run] = buildFixtureState().retainedRuns;
  assert.ok(run !== undefined, 'the fixture world has a retained run');
  return closedGoals({ retainedRuns: [{ ...run, ...change }] });
}

test('a closed goal is one the harness worked, the tracker closed and the harness judged done', () => {
  assert.deepEqual(
    retained({}).map((g) => g.ref),
    ['issue:357'],
  );
  const open = { state: 'open' as const, workItemState: null, changedAt: ago(5) };
  assert.deepEqual(retained({ stale: { lastSeenAt: ago(5), tracker: open } }), [], 'open in the tracker');
  assert.deepEqual(retained({ stale: { lastSeenAt: ago(5), tracker: null } }), [], 'the tracker has not said');
  const verdict = (v: Run['conclusion']['verdict']): Run['conclusion'] => ({
    verdict: v,
    by: null,
    note: '',
    at: null,
  });
  const delivery = { summary: '', by: 'assessor' as const, decidedAt: ago(5) };
  assert.deepEqual(retained({ conclusion: verdict('undeclared'), delivery: null }), [], 'nobody judged it done');
  assert.equal(retained({ conclusion: verdict('undeclared'), delivery }).length, 1);
  assert.deepEqual(retained({ conclusion: verdict('more_work'), delivery }), [], 'more work outranks a delivery');
});

test('the first visit sets the mark and celebrates nothing', () => {
  const { play, look: next } = newlyClosed([goal(1, 5)], null, NOW);
  assert.deepEqual(play, []);
  assert.deepEqual(next, { at: ago(0), known: ['issue:1'] });
});

test('closures since the last look are celebrated once, newest first', () => {
  const goals = [goal(1, 50), goal(2, 10), goal(3, 500)];
  const first = newlyClosed(goals, look(60, 'issue:3'), NOW);
  assert.deepEqual(
    first.play.map((g) => g.ref),
    ['issue:2', 'issue:1'],
  );
  assert.equal(first.away, true);
  assert.deepEqual(newlyClosed(goals, first.look, NOW).play, [], 'a reload does not replay it');
});

test('a close read late is still told, but not as since the last look, and an old one is not news', () => {
  const late = newlyClosed([goal(1, 10)], look(5), NOW);
  assert.equal(late.play.length, 1);
  assert.equal(late.away, false);
  assert.deepEqual(newlyClosed([goal(1, 3 * 24 * 60)], look(5), NOW).play, []);
});

test('a goal reopened and closed again is celebrated again', () => {
  const reopened = newlyClosed([], look(60, 'issue:1'), NOW).look;
  assert.equal(newlyClosed([goal(1, 1)], reopened, NOW).play.length, 1);
});

test('a stored look that cannot be read is no look', () => {
  for (const raw of [null, '', '{', 'null', '{"at":"never","known":[]}', '{"at":"2030-01-01T00:00:00Z"}'])
    assert.equal(parseLook(raw), null, String(raw));
  assert.deepEqual(parseLook(JSON.stringify(look(5, 'issue:1'))), look(5, 'issue:1'));
});

/** Runs readings of `[seconds, waiting, live]` and returns the seconds at which it cleared. */
function cleared(...readings: [number, number, boolean?][]): number[] {
  let watch = UNWATCHED;
  return readings.flatMap(([at, waiting, live = true]) => {
    const next = watchQueue(watch, { waiting, live, now: at * SETTLE_MS });
    watch = next.watch;
    return next.cleared ? [at] : [];
  });
}

test('the queue clears once, after asks stood in view and then none did', () => {
  assert.deepEqual(cleared([0, 2], [1, 1], [2, 0], [2.5, 0], [3, 0], [4, 0], [9, 0]), [3]);
});

test('the queue never clears on a first load, a flicker, a stale reading, a hidden tab or a dropped link', () => {
  assert.deepEqual(cleared([0, 0], [5, 0]), [], 'nothing ever waited');
  assert.deepEqual(cleared([0, 2], [2, 0], [2.5, 1], [3.2, 0], [3.9, 0]), [], 'an ask came back');
  assert.deepEqual(cleared([0, 2], [0.2, 0], [3, 0]), [], 'the asks were an old reading');
  assert.deepEqual(cleared([0, 2], [2, 2, false], [3, 0], [6, 0]), [], 'they went while nobody looked');
  assert.deepEqual(cleared([0, 2], [2, 0], [2.5, 0, false], [6, 0], [9, 0]), []);
});

test('a note stands clear of what is under it, and keeps its place where there is no room', () => {
  const note = { left: 100, right: 400, top: 10, bottom: 110 };
  const stop = (top: number, left = 200): typeof note => ({ left, right: left + 30, top, bottom: top + 20 });
  assert.equal(clearTop(note, [stop(150), stop(20, 500)], 900), 10);
  assert.equal(clearTop(note, [stop(130), stop(90)], 900), 154, 'the gap between the two is too short');
  assert.equal(clearTop(note, [stop(90)], 150), 10);
});

function draw(element: React.ReactElement): string {
  return decode(
    renderToStaticMarkup(
      createElement(RefLinks, {
        refUrls: {},
        openGoal: () => undefined,
        hasGoal: () => true,
        openPr: () => undefined,
        hasPr: () => true,
        children: element,
      }),
    ),
  );
}

test('the closed note names its goals as references, and caps a long list', () => {
  const onDone = (): void => undefined;
  const one = draw(createElement(ClosedNote, { news: { goals: [goal(364, 5)], away: true }, onDone }));
  assert.match(one, /Since you last looked:/);
  assert.match(one, /class="ref-goal"[^>]*>#364</);
  assert.ok(one.includes('Goal 364') && one.includes('aria-label="Dismiss"'));
  const goals = [1, 2, 3, 4, 5].map((n) => goal(n, n));
  const many = draw(createElement(ClosedNote, { news: { goals, away: false }, onDone }));
  assert.match(many, /Good news:/);
  assert.equal(many.split('class="ref-goal"').length - 1, 3);
  assert.match(many, /and 2 more/);
  assert.match(draw(createElement(ZeroNote, { onDone })), /Nothing needs you\./);
});

test('what closed goals earned is what the town recorded, and nothing where it recorded none', () => {
  const town = (paid: TownGlance['paid']): TownGlance => ({
    ...{ out: {}, crew: [], cogs: 0, freeGoes: 0, goals: 0, buildings: 0, picks: 0 },
    paid,
  });
  const both = town({ 'issue:1': { cogs: 16, freeGo: true }, 'issue:2': { cogs: 12, freeGo: true } });
  assert.equal(earnedBy([goal(1, 1)], both), '+16 cogs and a free go');
  assert.equal(earnedBy([goal(1, 1), goal(2, 2), goal(3, 3)], both), '+28 cogs and 2 free goes');
  assert.equal(earnedBy([goal(1, 1)], town({ 'issue:1': { cogs: 20, freeGo: false } })), '+20 cogs');
  assert.equal(earnedBy([goal(3, 3)], both), null);
  assert.equal(earnedBy([goal(1, 1)], null), null);
  const news = { goals: [goal(1, 1)], away: true };
  assert.ok(!draw(createElement(ClosedNote, { news, onDone: () => undefined })).includes('cn-party-earned'));
  const said = draw(createElement(ClosedNote, { news, earned: '+16 cogs', onDone: () => undefined }));
  assert.match(said, /cn-party-earned">\+16 cogs</);
});

test('the page holds an empty polite region over the line until there is something to say', () => {
  const view = buildViewModel({
    state: withAsks(buildFixtureState()),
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
  const actions = new Proxy({}, { get: () => () => undefined }) as CockpitActions;
  const html = draw(createElement(NeedsYouPage, { view, actions }));
  assert.ok(html.includes('<div class="cn-party-notes" role="status" aria-live="polite"></div>'));
});

test('a celebration takes no room on the line, and none of it moves under reduced motion', () => {
  const css = repoText('web/src/console/console.css');
  const block = css.slice(css.indexOf('/* Celebrations over'), css.indexOf('/* The Local tab'));
  assert.match(block, /\.cn-party \{\s*position: absolute;/);
  const calm = block.slice(block.indexOf('(prefers-reduced-motion: reduce)'));
  for (const name of ['note', 'run', 'rider', 'scene', 'confetti']) assert.ok(calm.includes(`.cn-party-${name}`), name);
});
