import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';

import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildViewModel, type CockpitView } from '../web/src/view/viewModel.js';
import type { CockpitActions, ConsoleTab } from '../web/src/cockpit/actions.js';
import type { ListenItem } from '../web/src/types.js';
import { withAsks } from './support/asks.js';
import { repoPath, repoText } from './support/paths.js';
import { decode } from './support/html.js';
import { placeQuery, readPlace } from '../web/src/cockpit/place.js';

(globalThis as { React?: typeof React }).React = React;

const { buildFixtureState } = await import('./support/cockpitFixtures.js');
const { ConsoleRoot } = await import('../web/src/console/ConsoleRoot.js');
const { RefLinks } = await import('../web/src/components/refs.js');
const { goalIssue } = await import('../web/src/view/goalRefs.js');
const { hasPrPage } = await import('../web/src/view/prPage.js');
const { askFamilies } = await import('../web/src/view/askFamilies.js');
const { assignedToYou, prsOnYou } = await import('../web/src/view/prsOnYou.js');

type State = CockpitView['state'];

function view(
  tab: ConsoleTab,
  mutate: (state: State) => void = () => {},
  where: Partial<Parameters<typeof buildViewModel>[0]> = {},
): CockpitView {
  const state = buildFixtureState();
  mutate(state);
  return buildViewModel({
    state: withAsks(state),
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
    tab,
    ...where,
  });
}

const actions = new Proxy({}, { get: () => () => undefined }) as CockpitActions;

function render(v: CockpitView): string {
  return decode(
    renderToStaticMarkup(
      createElement(RefLinks, {
        refUrls: v.state.refUrls,
        openGoal: () => undefined,
        hasGoal: (ref: string) => goalIssue(v.state, ref) !== undefined,
        openPr: () => undefined,
        hasPr: (n: number) => hasPrPage(v.state, n),
        children: createElement(ConsoleRoot, { view: v, actions }),
      }),
    ),
  );
}

/** The address with the queue's first ask opened, so its card and its Claude button are drawn. */
const firstOpen = (): { needsAsk: string | null } => ({ needsAsk: view('needs').needsYou[0]?.id ?? null });

const page = (html: string): string => html.slice(html.indexOf('class="pg pg-full cn-ny"'));
const prsPage = (html: string): string => html.slice(html.indexOf('class="pg pg-reading cn-prs'));

test('the tab is reached at ?tab=needs and named on the bar', () => {
  assert.equal(readPlace('?tab=needs').tab, 'needs');
  const html = render(view('home'));
  assert.match(html, />Needs you</);
  assert.ok(!html.includes('cn-ny-new'), 'the home tab carries no new tag');
  assert.ok(!(html.split('</nav>')[0] ?? '').includes('>Overview<'), 'the overview is no longer on the bar');
  assert.equal(readPlace('').tab, 'home', 'the cockpit opens on Home, not here');
});

test('no page draws the queue rail; Needs you is the queue', () => {
  const needs = render(view('needs'));
  assert.ok(!needs.includes('class="cn-rail"'), 'the page is the queue; the rail beside it would be the list twice');
  assert.ok(needs.includes('class="pg pg-full cn-ny"'));
  for (const tab of ['home', 'feed', 'tickets', 'insights'] as const) {
    assert.ok(!render(view(tab)).includes('class="cn-rail"'), `no rail on ${tab}`);
  }
});

test('the bar keeps the fleet controls on this tab, and the fleet is a row of tiles below the line', () => {
  const v = view('needs');
  const html = render(v);
  assert.ok(html.includes('fleet-control'), 'the controls stay on the bar');
  const cols = page(html);
  assert.ok(cols.includes('"cn-ny-fleet '));
  assert.ok(cols.indexOf('cn-gl"') < cols.indexOf('"cn-ny-fleet '), 'the fleet sits below the line');
  assert.ok(!cols.includes('cn-ny-prbox'), 'the pull requests are on their own tab');
  assert.ok(cols.includes(`>${v.live.length} of ${v.state.control.cap} out<`));
  assert.ok(cols.includes(`${v.upNext.length} queued`));
  assert.ok(v.live.length > 0, 'the fixture world has agents out');
  assert.equal(cols.split(/class="cn-ny-agent[ "]/).length - 1, v.live.length, 'every live agent is a card');
  const idle = view('needs', (state) => {
    state.agents = [];
  });
  assert.ok(page(render(idle)).includes('No agents out.'));
  assert.ok(!render(view('home')).includes('"cn-ny-fleet '));
});

test('a fleet tile with an open question opens that question, not the agent', async () => {
  const { tileAsk } = await import('../web/src/console/NeedsYouPage.js');
  const v = view('needs');
  const asking = v.live.find((agent) => v.escalationByAgent.has(agent.id));
  assert.ok(asking !== undefined, 'the fixture world has an agent with an open question');
  const ask = tileAsk(asking, v);
  assert.equal(ask, v.escalationByAgent.get(asking.id)?.id);
  assert.ok(v.needsYou.some((row) => row.id === ask));
  const quiet = v.live.find((agent) => !v.escalationByAgent.has(agent.id));
  if (quiet !== undefined) assert.equal(tileAsk(quiet, v), null);
  assert.ok(page(render(v)).includes('— answer its question'));
});

const railIds = (html: string): string[] =>
  [...html.matchAll(/class="cn-ny-rail-row[^"]*"[^>]*><i class="cn-gl-num">(\d+)<\/i><b>([^<]*)<\/b>/g)].map(
    (m) => `${m[1] ?? ''}:${m[2] ?? ''}`,
  );

test('the heading counts the asks, and no ask opens until one is picked', () => {
  const v = view('needs');
  const html = page(render(v));
  assert.ok(v.needsYou.length > 1, 'the fixture world has asks');
  assert.match(html, /<h1 class="pg-title">Needs you<\/h1><span class="pg-count">\d+ asks?<\/span>/);
  assert.ok(!html.includes('role="dialog"'), 'nothing is opened on arrival');
  assert.equal(html.split('class="cn-ny-item').length - 1, 0, 'and no ask is drawn as a card');
  assert.ok(!html.includes('Handled for you'), 'v2 draws no way to the handled page');
});

test('the rail lists every ask, numbered, each goal’s asks together in the order of its most pressing', () => {
  const v = view('needs');
  const html = page(render(v));
  const rows = railIds(html);
  assert.equal(rows.length, v.needsYou.length, 'every ask is on the rail');
  assert.deepEqual(
    rows.map((r) => Number(r.split(':')[0])),
    rows.map((_, i) => i + 1),
    'numbered from one, in the rail’s order',
  );
  const first = v.needsYou[0];
  assert.ok(first !== undefined);
  assert.ok(rows[0]?.endsWith(`:${first.summary ?? first.title}`), 'the queue’s first ask is number one');
  const seen: string[] = [];
  const order = v.needsYou.map((row) => row.goalRef ?? 'loose');
  for (const key of order) if (!seen.includes(key)) seen.push(key);
  const rail = html.slice(html.indexOf('class="cn-card cn-ny-rail"'));
  const heads = [...rail.matchAll(/class="cn-ny-rail-group"/g)].length;
  assert.equal(heads, seen.length, 'each goal is headed once, and the asks on none once');
  assert.ok(rail.includes('Not on the line'), 'the asks on no goal have their own group');
});

test('a train with several asks draws one numbered stop per ask, each naming its kind', () => {
  const v = view('needs', (state) => {
    const open = state.escalations.find((e) => e.id === 'esc-6');
    assert.ok(open !== undefined);
    state.escalations.push({ ...open, id: 'esc-6b', prompt: 'A second question on the same goal?' });
  });
  const html = page(render(v));
  const stops = [
    ...html.matchAll(
      /class="cn-gl-signal[^"]*"[^>]*>(?:<i class="cn-gl-dot[^"]*"><\/i>)?<i class="cn-gl-num">(\d+)<\/i><span class="cn-gl-kind">([^<]+)<\/span>/g,
    ),
  ];
  const onLine = v.needsYou.filter((row) => row.goalRef !== null);
  assert.ok(stops.length >= 2, 'the line draws stops');
  assert.ok(
    stops.every((m) => (m[2] ?? '').length > 0),
    'every stop names its kind',
  );
  assert.equal(new Set(stops.map((m) => m[1])).size, stops.length, 'no two stops share a number');
  assert.ok(stops.length <= onLine.length);
  const goal = v.needsYou.find((row) => row.id === 'esc-6b')?.goalRef;
  assert.ok(goal != null, 'the added ask is on a goal');
});

test('a picked ask opens in a modal, wherever it is, and its arrows follow the rail', () => {
  const v = view('needs');
  const rows = railIds(page(render(v)));
  const onGoal = v.needsYou.find((row) => row.goalRef != null);
  const loose = v.needsYou.find((row) => row.goalRef == null);
  assert.ok(onGoal !== undefined && loose !== undefined, 'the fixture world has asks on and off the line');
  for (const ask of [onGoal, loose]) {
    const html = page(render(view('needs', undefined, { needsAsk: ask.id })));
    const modal = html.slice(html.indexOf('class="cn-gl-callout-shade"'));
    assert.ok(html.includes('class="cn-gl-callout-shade"'), `${ask.id} opens in the modal`);
    assert.ok(modal.includes('role="dialog"') && modal.includes('cn-ny-ask-open'), 'with the ask card in it');
    const n = rows.findIndex((r) => r.endsWith(`:${ask.summary ?? ask.title}`)) + 1;
    assert.ok(modal.includes(`<i class="cn-gl-num">${String(n)}</i>`), 'numbered as the rail numbers it');
    assert.ok(modal.includes('aria-label="Close"'));
  }
});

test('the ask in front, its fold and the line’s folds are kept in the address', () => {
  const place = readPlace('?nask=a1&nfold=1&nopen=issue%3A1&nshut=issue%3A2,issue%3A3');
  assert.equal(place.needsAsk, 'a1');
  assert.equal(place.needsFolded, true);
  assert.deepEqual(place.needsOpen, ['issue:1']);
  assert.deepEqual(place.needsShut, ['issue:2', 'issue:3']);
  assert.equal(readPlace(placeQuery(place)).needsAsk, 'a1', 'and written back');
  const second = view('needs').needsYou[1];
  assert.ok(second !== undefined);
  const html = page(render(view('needs', undefined, { needsAsk: second.id, needsFolded: true })));
  assert.ok(html.includes('role="dialog"'), 'the ask the address names is open');
  assert.ok(!html.includes('cn-ny-ask-open'), 'folded, as the address says');
});

test('a goal or pull request holding an ask opens that ask in front, and its page stays on its reference', () => {
  const v = view('needs');
  const html = page(render(v));
  const onGoal = v.needsYou.find((row) => row.goalRef !== null);
  assert.ok(onGoal !== undefined);
  assert.match(
    html,
    /class="[^"]*cn-gl-title[^"]*"[^>]*title="[^"]* — put its ask in front"/,
    'the goal’s name on the line',
  );
  assert.ok(html.includes('class="cn-refs"'), 'the goal’s own page is still its reference');
  const onPr = v.needsYou.find((row) => row.id.startsWith('assigned:pr:'));
  assert.ok(onPr !== undefined, 'the fixture world has an assigned pull request');
  const number = Number(/pr:(\d+)/.exec(onPr.id)?.[1]);
  const modal = prsPage(render(view('prs', undefined, { prsOpen: number })));
  assert.ok(modal.includes('role="dialog"'), 'the pull request opens in the modal on its own tab');
  assert.ok(modal.split('role="dialog"')[1]?.includes('cn-ny-ask'), 'and draws its ask with the ask’s own controls');
});

test('a goal opened from Needs you is a page, drawn in its place like from any tab', () => {
  const base = view('needs');
  const goalRef = base.needsYou.find((row) => row.goalRef !== null)?.goalRef ?? null;
  assert.ok(goalRef !== null);
  const html = render(view('needs', undefined, { selectedGoal: goalRef }));
  assert.ok(!html.includes('class="pg pg-full cn-ny"'), 'the goal page replaces Needs you');
  assert.ok(!html.includes('cn-backdrop'), 'nothing is drawn over it');
  assert.match(html, /class="cn-crumb"[\s\S]*Needs you/, 'the crumb leads back to Needs you');
});

test('askFamilies keeps the queue’s order inside a family and drops empty families', () => {
  const v = view('needs');
  const groups = askFamilies(v.needsYou);
  assert.equal(
    groups.reduce((n, g) => n + g.rows.length, 0),
    v.needsYou.length,
    'an ask was lost or drawn twice',
  );
  for (const group of groups) {
    assert.ok(group.rows.length > 0);
    const order = group.rows.map((row) => v.needsYou.indexOf(row));
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
      `${group.family} re-sorted the queue`,
    );
  }
});

test('the pull requests are their own tab, reached at ?tab=prs and counted on the bar', () => {
  assert.equal(readPlace('?tab=prs').tab, 'prs');
  const html = render(view('prs'));
  assert.match(html.split('</nav>')[0] ?? '', />PRs<i class="cn-badge">\d+<\/i>/);
  assert.match(
    prsPage(html),
    /<h1 class="pg-title">Pull requests<\/h1><span class="pg-count">\d+ waiting on you<\/span>/,
  );
});

test('each pull request waiting on the operator is one line, under the section of what they do with it', () => {
  const v = view('prs');
  const html = prsPage(render(v));
  const sectionOf = (n: number): string => {
    const at = html.indexOf(`>PR ${String(n)}<`);
    const heads = [...html.slice(0, at).matchAll(/<h3[^>]*>([^<]*)/g)];
    return (heads[heads.length - 1]?.[1] ?? '').trim();
  };
  for (const { pr } of prsOnYou(v.state.world.pullRequests)) {
    const expected = assignedToYou(pr) ? 'Review for someone' : undefined;
    if (expected !== undefined) assert.equal(sectionOf(pr.number), expected, `#${pr.number}`);
  }
  const comments = v.state.world.pullRequests.find((pr) => pr.unresolvedComments.length > 0 && !assignedToYou(pr));
  assert.ok(comments, 'the fixtures carry a pull request with an open thread');
  assert.ok(['Your call', 'Answer comments'].includes(sectionOf(comments.number)));
  const order = ['Your call', 'Answer comments', 'Say what it does', 'Needs a reviewer', 'Review for someone']
    .map((t) => html.search(new RegExp(`<h3[^>]*>${t}<`)))
    .filter((at) => at >= 0);
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    'the sections are not in the page’s order',
  );
});

test('a row opens its pull request in a modal over the page, kept in the address, and steps through the rows', () => {
  assert.equal(readPlace('?tab=prs&popen=413').prsOpen, 413);
  assert.equal(placeQuery({ ...readPlace('?tab=prs'), prsOpen: 411 }).includes('popen=411'), true);
  const v = view('prs');
  const closed = prsPage(render(v));
  assert.ok(!closed.includes('role="dialog"'), 'nothing opens until a row is picked');
  const first = prsOnYou(v.state.world.pullRequests)[0]?.pr;
  assert.ok(first);
  const open = prsPage(render(view('prs', undefined, { prsOpen: first.number })));
  assert.match(open, /role="dialog" aria-label="Pull request \d+ of \d+"/);
  assert.match(
    prsPage(render(view('prs', undefined, { prsOpen: 99999 }))),
    /aria-label="Pull request 1 of/,
    'a pull request no longer waiting gives way to the first',
  );
});

test('a stack with asks on two of its pull requests is one block, top first, and its modal draws the stack beside the ask', () => {
  const v = view('prs', (s) => {
    for (const pr of s.world.pullRequests) {
      if (pr.branch.startsWith('issue/390/')) pr.attention = { ...pr.attention, status: 'you' };
    }
  });
  const html = prsPage(render(v));
  const block = html.indexOf('Stacks waiting on you');
  assert.ok(block >= 0, 'no stack block is drawn');
  const payment = v.state.world.pullRequests.find((pr) => pr.branch === 'issue/390/payment');
  const refunds = v.state.world.pullRequests.find((pr) => pr.branch === 'issue/390/refunds');
  assert.ok(payment && refunds, 'the fixtures must carry a two-PR stack on #390');
  const top = html.indexOf(`>PR ${String(refunds.number)}<`, block);
  const bottom = html.indexOf(`>PR ${String(payment.number)}<`, block);
  assert.ok(top > block && top < bottom, 'the stack is not drawn top first');
  const body = html.slice(html.indexOf('cn-prs-sec'));
  assert.equal(body.split(`>PR ${String(payment.number)}<`).length - 1, 1, 'a stacked pull request is drawn twice');
  const modal = prsPage(render({ ...v, prsOpen: payment.number }));
  assert.ok(modal.includes('aria-label="The stack"'), 'the modal draws the stack');
  assert.match(modal, /aria-label="Pull request 1 of/, 'the stack’s bottom rung is the first stop');
});

test('listening: a filled pill, and every Claude button sends', () => {
  const html = page(
    render(view('needs', (s) => (s.listener = { state: 'listening', on: null, queue: [], sent: [] }), firstOpen())),
  );
  assert.ok(html.includes('cn-ny-on">Claude is listening'));
  assert.ok(html.includes('Talk it through'));
  assert.ok(!html.includes('Open in Claude'));
  assert.ok(!html.includes('Start listen loop'));
});

test('busy: the pill names what the chat is on and what is queued', () => {
  const html = page(
    render(
      view(
        'needs',
        (s) => {
          s.listener = {
            state: 'busy',
            on: { kind: 'pr', number: 412 },
            queue: [{ kind: 'pr', number: 413 }],
            sent: [],
          };
        },
        firstOpen(),
      ),
    ),
  );
  assert.match(html, /Claude is on <span class="ref-pair">.*?PR 412.*?<\/span> · 1 queued/);
  assert.ok(html.includes('Talk it through'));
});

test('off: a dashed pill, a deep link to start the loop, Copy, and a listen link on every row', () => {
  const v = view('needs', (s) => (s.listener = { state: 'off', on: null, queue: [], sent: [] }), firstOpen());
  const html = page(render(v));
  assert.ok(html.includes('cn-ny-off">No Claude chat listening'));
  assert.ok(html.includes('Start listen loop ↗'));
  assert.ok(html.includes('>Copy<'));
  assert.ok(html.includes(`q=${encodeURIComponent('/lubbdubb:listen').replace(/%20/g, '+')}`));
  assert.ok(html.includes('Talk it through ↗'));
  assert.ok(!html.includes('Open in Claude'));
  assert.ok(!html.includes('lubbdubb%3Anext'));
  const prs = prsPage(render(view('prs', (s) => (s.listener = { state: 'off', on: null, queue: [], sent: [] }))));
  assert.ok(prs.includes('Talk it through ↗'));
  assert.ok(!prs.includes('lubbdubb%3Apr'));
});

test('off with no desktop folder: no deep links drawn, Copy still offered', () => {
  const html = page(
    render(
      view('needs', (s) => {
        s.config.desktopFolder = '';
        s.listener = { state: 'off', on: null, queue: [], sent: [] };
      }),
    ),
  );
  assert.ok(!html.includes('Open in Claude'));
  assert.ok(!html.includes('Start listen loop'));
  assert.ok(html.includes('>Copy<'));
});

test('the top bar says under its name whether a Claude chat is listening, on every tab', () => {
  const on = render(view('home', (s) => (s.listener = { state: 'listening', on: null, queue: [], sent: [] })));
  assert.ok(on.includes('cn-listen-mark cn-listen-mark-listening'));
  assert.ok(on.includes('Claude listening'));
  assert.ok(on.includes('cn-ident cn-ident-listening'), 'the logo glows while a chat listens');
  const busy = render(
    view(
      'feed',
      (s) =>
        (s.listener = {
          state: 'busy',
          on: { kind: 'pr', number: 412 },
          queue: [
            { kind: 'pr', number: 413 },
            { kind: 'pr', number: 426 },
          ],
          sent: [],
        }),
    ),
  );
  assert.ok(busy.includes('Claude working'));
  const ident = /<span class="cn-ident-text">([\s\S]*?)<\/div>/.exec(busy)?.[1] ?? '';
  assert.ok(ident.includes('Claude working') && !ident.includes('412'), 'the line says a chat is working, not on what');
  const off = render(view('tickets', (s) => (s.listener = { state: 'off', on: null, queue: [], sent: [] })));
  assert.ok(off.includes('Claude off'));
  assert.ok(off.includes('cn-ident cn-ident-off'), 'and no glow while none does');
});

test('the listen band stands under the bar only while nobody listens and something waits', () => {
  const band = 'no Claude chat is listening.';
  const off = render(view('home', (s) => (s.listener = { state: 'off', on: null, queue: [], sent: [] })));
  assert.ok(off.includes('listen-band'));
  assert.match(off, /\d+ asks?( and \d+ pull requests?)? waiting, and no Claude chat is listening\./);
  assert.ok(off.includes('Snooze today'));
  const on = render(view('home', (s) => (s.listener = { state: 'listening', on: null, queue: [], sent: [] })));
  assert.ok(!on.includes(band));
  const busy = render(
    view('home', (s) => (s.listener = { state: 'busy', on: { kind: 'pr', number: 412 }, queue: [], sent: [] })),
  );
  assert.ok(!busy.includes(band));
});

test('a sent item draws the strip under its card', () => {
  const sentAt = new Date(Date.now() - 120_000).toISOString();
  const pr: ListenItem = { kind: 'pr', number: 412 };
  const html = prsPage(
    render(
      view('prs', (s) => (s.listener = { state: 'listening', on: null, queue: [], sent: [{ item: pr, sentAt }] })),
    ),
  );
  assert.ok(html.includes('In your Claude chat · sent 2m ago'));
});

test('an item the chat is on or has queued shows a mark, not a second Talk it through', () => {
  const on: ListenItem = { kind: 'pr', number: 412 };
  const queued: ListenItem = { kind: 'pr', number: 413 };
  for (const state of ['busy', 'off'] as const) {
    const html = prsPage(
      render(
        view(
          'prs',
          (s) => (s.listener = { state, on, queue: [queued], sent: [{ item: on, sentAt: new Date().toISOString() }] }),
        ),
      ),
    );
    assert.ok(html.includes('Claude is on this'), state);
    assert.ok(html.includes('Queued for your Claude chat'), state);
  }
});

test('only the listen controls call listenSend, and the shell hands it to every DesktopLink', () => {
  const plumbing = new Set([
    'web/src/api.ts',
    'web/src/cockpit/actions.ts',
    'web/src/cockpit/useCockpitActions.ts',
    'web/src/App.tsx',
  ]);
  const walk = (dir: string): string[] =>
    readdirSync(repoPath(dir)).flatMap((name) => {
      const rel = `${dir}/${name}`;
      return statSync(repoPath(rel)).isDirectory() ? walk(rel) : /\.tsx?$/.test(name) ? [rel] : [];
    });
  const callers = walk('web/src').filter((file) => !plumbing.has(file) && /\blistenSend\b/.test(repoText(file)));
  assert.deepEqual(callers, ['web/src/console/listenControls.tsx']);
});

test('an opened ask draws the ask panel’s own body in place of its summary and verb', async () => {
  const { AskCard } = await import('../web/src/console/askCard.js');
  const { needBody } = await import('../web/src/console/NeedsBand.js');
  const v = view('needs');
  const row = v.needsYou.find((r) => r.kind === 'placement');
  assert.ok(row, 'the fixture holds a placement ask');
  const draw = (children: React.ReactNode): string =>
    decode(
      renderToStaticMarkup(
        createElement(RefLinks, {
          refUrls: v.state.refUrls,
          openGoal: () => undefined,
          hasGoal: () => true,
          openPr: () => undefined,
          hasPr: () => true,
          children,
        }),
      ),
    );
  const card = (expanded: boolean): string =>
    draw(
      createElement(AskCard, {
        row,
        view: v,
        claude: null,
        expanded,
        onExpand: () => undefined,
        actions,
      }),
    );
  const folded = card(false);
  assert.match(folded, /aria-expanded="false"/);
  assert.doesNotMatch(folded, /cn-ny-askmore/);
  assert.match(folded, /class="cn-ny-body"/);
  assert.match(folded, />Pick a parent</);

  const opened = card(true);
  assert.match(opened, /aria-expanded="true"/);
  assert.match(opened, /cn-ny-ask-open/);
  const anyId = (html: string): string => html.replace(/id="[^"]*"/g, 'id=""');
  assert.ok(anyId(opened).includes(anyId(draw(needBody(row, v, actions)))), 'the body is the panel’s, verbatim');
  assert.doesNotMatch(opened, /class="cn-ny-body"/);
  assert.doesNotMatch(opened, />Pick a parent</);
});

test('the PRs tab ends with every open pull request not waiting on the operator', () => {
  const v = view('prs');
  const html = prsPage(render(v));
  const rest = html.indexOf('Moving without you');
  assert.ok(rest > html.indexOf('cn-prs-head'), 'the section comes last');
  const waiting = new Set(prsOnYou(v.state.world.pullRequests).map((row) => row.pr.number));
  const others = v.state.world.pullRequests.filter((pr) => !waiting.has(pr.number));
  assert.ok(others.length > 0, 'the fixtures carry an open pull request not on the operator');
  for (const pr of others) assert.ok(html.indexOf(`>PR ${String(pr.number)}<`, rest) > rest, `#${pr.number}`);
});

test('a folded feature hides its goals, and its row carries every ask under it', () => {
  const open = render(view('needs'));
  const stops = (html: string): number => html.match(/class="cn-gl-signal[ "]/g)?.length ?? 0;
  assert.ok(open.includes('Fold the goals under the feature Checkout and payments'));
  assert.ok(open.includes('Fold the parts of Move checkout to the new payment provider'));
  const shut = render(view('needs', () => undefined, { needsShut: ['feature:payments:350'] }));
  assert.ok(shut.includes('Show the goals under the feature Checkout and payments'), 'the node shows a plus');
  assert.ok(!shut.includes('Fold the parts of Move checkout to the new payment provider'), 'its goals are hidden');
  assert.match(shut, /\d+ goals/, 'the row says how many goals it holds');
  assert.ok(stops(open) > 0, 'the fixture holds asks on the line');
  assert.equal(stops(shut), stops(open), 'every ask under a folded feature is still a stop on the line');
});

test('a goal drawn as its parts has no track of its own between the fork and the rejoin', () => {
  const tracks = (html: string, from: number, to: number): number =>
    html.match(new RegExp(`class="cn-gl-track" d="M${String(from)}[.\\d]*,[\\d.]+ H${String(to)}[.\\d]*"`, 'g'))
      ?.length ?? 0;
  const at = (open: boolean): string =>
    render(view('needs', () => undefined, open ? { needsOpen: ['issue:390'] } : { needsShut: ['issue:390'] }));
  const [shut, split] = [at(false), at(true)];
  assert.equal(tracks(shut, 71, 928) - tracks(split, 71, 928), 1, 'its one track from Intake to Watch is gone');
  assert.equal(tracks(split, 71, 244) - tracks(shut, 71, 244), 1, 'for one to the fork');
  assert.equal(tracks(split, 612, 928) - tracks(shut, 612, 928), 1, 'and one from the rejoin');
  assert.match(at(true), /class="cn-gl-merged"[^>]*>1 of 6 merged</);
  assert.ok(!at(false).includes('>1 of 6 merged<'), 'folded, there is no gap to say it in');
});

test('only the agents on a priority goal are rockets, on its parts too, and its track is like any other', () => {
  const rockets = (html: string): number => html.match(/class="cn-gl-rocket"/g)?.length ?? 0;
  const draw = (flagged: boolean, open: boolean): string =>
    render(
      view(
        'needs',
        (state) => {
          state.world.issues = state.world.issues.map((i) => (flagged ? i : { ...i, priority: null }));
          state.tasks = state.tasks.map((t) =>
            t.agentId === 'agent-a4' ? { ...t, originRef: 'issue:390:part:refunds' } : t,
          );
        },
        open ? { needsOpen: ['issue:390'] } : { needsShut: ['issue:390'] },
      ),
    );
  const drawn = (html: string): string[] =>
    (/<svg class="cn-gl-svg".*?<\/svg>/s.exec(html)?.[0].match(/<path class="[^"]*"/g) ?? [])
      .map((path) => path.replace(' cn-gl-comet-priority', ''))
      .sort();
  for (const open of [true, false]) {
    assert.ok(rockets(draw(true, open)) > 0);
    assert.equal(rockets(draw(false, open)), 0);
    assert.deepEqual(drawn(draw(true, open)), drawn(draw(false, open)));
  }
});

test('a feature’s name on the line opens it on the Features tab; a module’s name is plain', async () => {
  const { OwnerLabel } = await import('../web/src/console/goalLineOwners.js');
  const opened: number[] = [];
  const folds: [string, boolean][] = [];
  const head = {
    key: 'f',
    fold: 'feature::350',
    folded: false,
    label: 'Checkout',
    ref: 'issue:350',
    y: 0,
    count: 2,
    train: null,
  };
  const clicks = (node: unknown): (() => void)[] => {
    if (node === null || typeof node !== 'object') return [];
    if (Array.isArray(node)) return node.flatMap(clicks);
    const props = (node as { props?: { onClick?: () => void; children?: unknown } }).props;
    return [...(props?.onClick === undefined ? [] : [props.onClick]), ...clicks(props?.children)];
  };
  const feature = OwnerLabel({
    head: { ...head, urgent: false, kind: 'feature', feature: 350 },
    height: 20,
    room: 0,
    waiting: 0,
    onFeature: (n) => opened.push(n),
    onFold: (key, open) => folds.push([key, open]),
  });
  for (const click of clicks(feature)) click();
  assert.deepEqual(opened, [350], 'the name opens the Feature');
  assert.deepEqual(folds, [['feature::350', false]], 'the node folds it');
  const module = OwnerLabel({
    head: { ...head, fold: 'module:', urgent: false, kind: 'module', ref: null, feature: null },
    height: 20,
    room: 0,
    waiting: 0,
    onFeature: () => assert.fail('a module opens nothing'),
    onFold: () => undefined,
  });
  assert.equal(clicks(module).length, 1, 'a module’s only control is its fold');
});
