import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildViewModel } from '../web/src/view/viewModel.js';
import type { CockpitView } from '../web/src/view/viewModel.js';
import type { CockpitActions } from '../web/src/cockpit/actions.js';
import { repoPath } from './support/paths.js';

(globalThis as { React?: typeof React }).React = React;

const { buildFixtureState } = await import('./support/cockpitFixtures.js');
const { PullRequestsPage } = await import('../web/src/console/PullRequestsPage.js');
const { RefLinks } = await import('../web/src/components/refs.js');
const { goalIssue } = await import('../web/src/view/goalRefs.js');
const { hasPrPage } = await import('../web/src/view/prPage.js');
const { rackByGoal } = await import('../web/src/view/prRack.js');

function view(over: Partial<CockpitView['state']> = {}): CockpitView {
  const state = { ...buildFixtureState(), ...over };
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
    tab: 'prs',
  });
}

const actions = new Proxy({}, { get: () => () => undefined }) as CockpitActions;

const render = (v: CockpitView): string =>
  renderToStaticMarkup(
    createElement(RefLinks, {
      refUrls: v.state.refUrls,
      openGoal: () => undefined,
      hasGoal: (ref: string) => goalIssue(v.state, ref) !== undefined,
      openPr: () => undefined,
      hasPr: (n: number) => hasPrPage(v.state, n),
      children: createElement(PullRequestsPage, { view: v, actions }),
    }),
  );

const CARD = /class="cn-prcard[ "]/g;
const cards = (html: string): string[] => html.split(CARD).slice(1);

test('every open pull request is a card, and every card carries a way to the pull request it names', () => {
  const v = view();
  const drawn = cards(render(v));
  assert.equal(drawn.length, v.state.world.pullRequests.length, 'a pull request is not drawn as a card');
  for (const card of drawn) {
    const at = card.indexOf('cn-refs');
    assert.ok(at > 0, 'a pull-request card has no refs slot at all');
    assert.match(card.slice(at), /#\d+/, "a pull-request card's refs slot is empty");
  }
});

test('a card’s references sit beside its title, never inside it', () => {
  for (const card of cards(render(view()))) {
    const at = card.indexOf('cn-prcard-title');
    assert.ok(at > 0, 'a card has no title control');
    const title = card.slice(at, card.indexOf('</button>', at));
    assert.ok(!title.includes('ref-goal'), 'a reference was drawn inside the title control');
  }
});

test('a pull-request card draws the agent on its branch instead of its checks', () => {
  const state = buildFixtureState();
  const live = state.agents.filter((a) => a.endedAt === null);
  const branches = new Set(
    live.map((a) => state.tasks.find((t) => t.id === a.taskId)?.branch).filter((b) => b != null),
  );
  const staffed = state.world.pullRequests.filter((pr) => branches.has(pr.branch));
  assert.ok(staffed.length > 0, 'the fixtures must put an agent on an open pull request’s branch');

  const cardFor = (html: string, title: string): string => {
    const found = cards(html).find((chunk) => chunk.includes(title));
    assert.ok(found, `no card drew "${title}"`);
    return found.slice(found.indexOf('cn-prcard-marks'));
  };

  const html = render(view());
  for (const pr of staffed) {
    const card = cardFor(html, pr.title);
    assert.match(card, /cn-onit/, `#${pr.number} has an agent on its branch and does not say so`);
    assert.ok(!card.includes('"ck '), `#${pr.number} draws its checks beside a live agent`);
  }
  assert.match(html, /class="cn-onit"[^>]*aria-label="Agent on it/, 'the mark carries no accessible name');

  const quiet = render(
    view({ agents: state.agents.map((a) => ({ ...a, endedAt: a.endedAt ?? new Date().toISOString() })) }),
  );
  assert.ok(!quiet.includes('cn-onit'), 'a finished agent still holds a pull request');
  for (const pr of staffed) assert.match(cardFor(quiet, pr.title), /"ck /, `#${pr.number} lost its checks`);
});

test('the stacked cut is a ceiling, off the card’s own width', async () => {
  const { readFile } = await import('node:fs/promises');
  const sheet = await readFile(repoPath('web/src/console/console.css'), 'utf8');
  assert.match(sheet, /\.cn-rows\s*\{[^}]*container:\s*cn-rows\s*\/\s*inline-size/, 'the rows are not a container');
  const query = /@container cn-rows \(min-width: \d+px\) \{([\s\S]*?)\n\}/.exec(sheet);
  assert.ok(query, 'the sheet carries no ceiling for the stacked cut');
  assert.match(query[1] ?? '', /--cn-cols-line/, 'the wide shape does not take the one-line rail');
  assert.match(query[1] ?? '', /display:\s*contents/, 'the strip’s slots do not rejoin the row’s grid');
});

test('rackByGoal nests a stack under its base and orders goals by number, no goal last', () => {
  const state = buildFixtureState();
  const fleet = state.world.pullRequests.filter((pr) => pr.viewerAssignment === undefined);
  const groups = rackByGoal(state, fleet);
  assert.equal(groups[groups.length - 1]?.goal, null, 'the PRs with no goal are not last');
  const numbers = groups.flatMap((g) => (g.goal === null ? [] : [Number(g.goal.slice('issue:'.length))]));
  assert.deepEqual(
    numbers,
    [...numbers].sort((a, b) => a - b),
    'goals are not in number order',
  );
  const g390 = groups.find((g) => g.goal === 'issue:390');
  assert.ok(g390, 'goal #390 has no group');
  const refunds = g390.rungs.find((r) => r.pr.branch === 'issue/390/refunds');
  const payment = g390.rungs.find((r) => r.pr.branch === 'issue/390/payment');
  assert.equal(payment?.depth, 0);
  assert.equal(refunds?.depth, 1);
  assert.equal(refunds?.base, payment?.pr.number);
  assert.ok(g390.rungs.indexOf(payment!) < g390.rungs.indexOf(refunds!), 'the base is not first');
  assert.equal(groups.flatMap((g) => g.rungs).length, fleet.length, 'a pull request went missing or was drawn twice');
});
