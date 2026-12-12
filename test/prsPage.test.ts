import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildViewModel, type CockpitView } from '../web/src/view/viewModel.js';
import type { CockpitActions } from '../web/src/cockpit/actions.js';
import { decode } from './support/html.js';

(globalThis as { React?: typeof React }).React = React;

const { buildFixtureState } = await import('./support/cockpitFixtures.js');
const { buildPrsPage } = await import('../web/src/view/prsPage.js');
const { PullRequestsPage } = await import('../web/src/console/PullRequestsPage.js');
const { RefLinks } = await import('../web/src/components/refs.js');
const { goalIssue } = await import('../web/src/view/goalRefs.js');
const { hasPrPage } = await import('../web/src/view/prPage.js');

type State = CockpitView['state'];
type Pr = State['world']['pullRequests'][number];

/** The fixtures with nothing on the operator but what the test puts there. */
function quiet(mutate: (state: State) => void): State {
  const state = buildFixtureState();
  for (const pr of state.world.pullRequests) {
    pr.attention = { status: 'harness', reasons: ['the fleet is on it'] };
    pr.unresolvedComments = [];
    delete pr.viewerAssignment;
    delete pr.assignAsk;
    pr.body = 'described';
  }
  mutate(state);
  return state;
}

const onYou = (pr: Pr | undefined): void => {
  assert.ok(pr);
  pr.attention = { status: 'you', reasons: ['a merge is waiting on your verdict'] };
};

const byBranch = (state: State, branch: string): Pr | undefined =>
  state.world.pullRequests.find((pr) => pr.branch === branch);

test('a stack with asks on two of its pull requests is lifted out of the sections, its rungs bottom first', () => {
  const state = quiet((s) => {
    onYou(byBranch(s, 'issue/390/payment'));
    onYou(byBranch(s, 'issue/390/refunds'));
  });
  const page = buildPrsPage(state, []);
  const payment = byBranch(state, 'issue/390/payment');
  const refunds = byBranch(state, 'issue/390/refunds');
  assert.equal(page.stacks.length, 1);
  assert.deepEqual(
    page.stacks[0]?.rungs.slice(0, 2).map((r) => r.rung.prNumber),
    [payment?.number, refunds?.number],
    'every open rung is in the block, bottom first',
  );
  assert.equal(page.stacks[0]?.stops.length, 2);
  assert.ok(
    page.sections.every((s) =>
      s.rows.every((row) => row.stack === null || !page.stacks.some((b) => b.stack === row.stack)),
    ),
    'a rung of a lifted stack is also drawn in a section',
  );
  assert.deepEqual(
    page.stops.slice(0, 2),
    [payment?.number, refunds?.number],
    'the stack’s asks are not the first stops, bottom first',
  );
});

test('a stack with one ask stays in its section, and its other rungs are one row under Moving without you', () => {
  const state = quiet((s) => onYou(byBranch(s, 'issue/390/payment')));
  const page = buildPrsPage(state, []);
  const payment = byBranch(state, 'issue/390/payment');
  assert.equal(page.stacks.length, 0);
  const row = page.sections.find((s) => s.verb === 'call')?.rows.find((r) => r.pr.number === payment?.number);
  assert.ok(row, 'the rung is not in Your call');
  assert.ok(row.stack !== null, 'the row does not know its stack');
  assert.deepEqual(page.stops, [payment?.number]);
  const stack = state.stacks.find((st) => st.rungs.some((r) => r.prNumber === payment?.number));
  const others = (stack?.rungs.length ?? 0) - 1;
  if (others >= 2)
    assert.ok(
      page.rest.some((r) => r.kind === 'stack'),
      'the stack’s other rungs are not one row',
    );
});

test('somebody asking the operator to review puts it under Review for someone, whatever else holds', () => {
  const state = quiet((s) => {
    const pr = s.world.pullRequests[0];
    assert.ok(pr);
    pr.viewerAssignment = 'reviewer-required';
    pr.attention = { status: 'you', reasons: ['Priya asked you'], assignedToYou: 'reviewer-required' };
    pr.unresolvedComments = [{ id: 'c1', author: 'priya', body: 'why?', handled: false }];
  });
  const page = buildPrsPage(state, []);
  assert.equal(page.sections.find((s) => s.verb === 'review')?.rows[0]?.pr.number, state.world.pullRequests[0]?.number);
  assert.ok(!page.sections.some((s) => s.verb === 'comments'));
});

test('every open pull request is drawn once: on the operator, in a stack block, or moving without them', () => {
  const state = buildFixtureState();
  const page = buildPrsPage(state, []);
  const drawn = [
    ...page.stacks.flatMap((b) => b.rungs.flatMap((r) => (r.row === null ? [] : [r.row.pr.number]))),
    ...page.sections.flatMap((s) => s.rows.map((r) => r.pr.number)),
    ...page.rest.flatMap((r) => (r.kind === 'pr' ? [r.row.pr.number] : r.prs.map((p) => p.number))),
  ];
  assert.deepEqual(
    [...drawn].sort((a, b) => a - b),
    state.world.pullRequests.map((pr) => pr.number).sort((a, b) => a - b),
  );
});

const actions = new Proxy({}, { get: () => () => undefined }) as CockpitActions;

function renderOpen(state: State, prsOpen: number): string {
  const v = buildViewModel({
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
    prsOpen,
  });
  return decode(
    renderToStaticMarkup(
      createElement(RefLinks, {
        refUrls: v.state.refUrls,
        openGoal: () => undefined,
        hasGoal: (ref: string) => goalIssue(v.state, ref) !== undefined,
        openPr: () => undefined,
        hasPr: (n: number) => hasPrPage(v.state, n),
        children: createElement(PullRequestsPage, { view: v, actions }),
      }),
    ),
  );
}

test('the stack beside the ask offers to land it all only when the server offers it, and says what holds it otherwise', () => {
  const build = (offer: boolean): string => {
    const state = quiet((s) => onYou(byBranch(s, 'issue/390/payment')));
    const payment = byBranch(state, 'issue/390/payment');
    const stack = state.stacks.find((st) => st.rungs.some((r) => r.prNumber === payment?.number));
    assert.ok(stack && payment);
    state.stackLandings = [
      {
        ref: stack.ref,
        offer,
        blockedBy: offer ? null : '#414 CI failing',
        blockedPr: null,
        landing: null,
        landed: 0,
      },
    ];
    return renderOpen(state, payment.number);
  };
  assert.match(build(true), />Land all \d+</);
  const held = build(false);
  assert.ok(!held.includes('>Land all'), 'the land button is offered while a rung is held');
  assert.ok(held.includes('Held: #414 CI failing'));
});

test('a rung that waits on nobody here claims no verb, in the stack beside the ask or anywhere', () => {
  const state = quiet((s) => {
    onYou(byBranch(s, 'issue/390/payment'));
    onYou(byBranch(s, 'issue/390/refunds'));
  });
  const page = buildPrsPage(state, []);
  const quietRung = page.stacks[0]?.rungs.find((r) => r.row !== null && r.row.reasons.length === 0)?.row;
  assert.ok(quietRung, 'the fixture stack has a rung that waits on nobody');
  assert.equal(quietRung.verb, null);
  const payment = byBranch(state, 'issue/390/payment');
  assert.ok(payment);
  assert.ok(renderOpen(state, payment.number).includes('nothing from you'), 'the rail names a quiet rung as such');
});

test('a stopped landing says it stopped and why, and never reads as still landing', () => {
  const state = quiet((s) => onYou(byBranch(s, 'issue/390/payment')));
  const payment = byBranch(state, 'issue/390/payment');
  const stack = state.stacks.find((st) => st.rungs.some((r) => r.prNumber === payment?.number));
  assert.ok(stack && payment);
  const at = new Date().toISOString();
  state.stackLandings = [
    {
      ref: stack.ref,
      offer: false,
      blockedBy: '#414 CI failing',
      blockedPr: null,
      landing: {
        id: 'l1',
        ref: stack.ref,
        rungs: stack.rungs.map((r) => r.prNumber),
        status: 'stopped',
        reason: '#414 CI failed',
        createdAt: at,
        updatedAt: at,
      },
      landed: 1,
    },
  ];
  const html = renderOpen(state, payment.number);
  assert.ok(html.includes('Landing stopped: #414 CI failed'));
  assert.ok(!html.includes('merged so far'), 'a stopped landing reads as still landing');
  assert.ok(html.includes('Held: #414 CI failing'));
});

test('a pull request that leaves the stops while open gives way to the first stop', () => {
  const state = quiet((s) => {
    onYou(byBranch(s, 'issue/390/payment'));
    const other = s.world.pullRequests.find((pr) => !pr.branch.startsWith('issue/390/'));
    onYou(other);
  });
  const html = renderOpen(state, 99999);
  assert.match(html, /aria-label="Pull request 1 of 2"/);
});
