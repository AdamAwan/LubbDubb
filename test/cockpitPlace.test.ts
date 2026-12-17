import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LIVE_WORK,
  NOWHERE,
  placeQuery,
  readPlace,
  goalMove,
  leavesPanel,
  openDrawer,
  statePick,
  widenedFor,
  type Place,
} from '../web/src/cockpit/place.js';
import { GOAL_SECTIONS, GOAL_TABS } from '../web/src/view/goalPage.js';

const at = (over: Partial<Place> = {}): Place => ({ ...NOWHERE, ...over });

test('the overview with nothing open is a bare URL', () => {
  assert.equal(placeQuery(NOWHERE), '');
  assert.deepEqual(readPlace(''), NOWHERE);
  assert.deepEqual(readPlace('?'), NOWHERE);
});

test('every place round-trips through the query string', () => {
  const places: Place[] = [
    at({ tab: 'tickets' }),
    at({ tab: 'tickets', ticketTracking: 'frozen', ticketState: 'In Review' }),
    at({ tab: 'tickets', ticketFeature: 812, ticketGroup: 'flat', ticketOrder: 'changed' }),
    at({ tab: 'tickets', ticketFeature: 'none' }),
    at({ tab: 'tickets', ticketView: 'card' }),
    at({ tab: 'tickets', ticketView: 'card', ticketColumns: ['Closed', 'Removed'] }),
    at({ tab: 'tickets', ticketColumns: ['Removed'] }),
    at({ panel: 'record' }),
    at({ goal: 'issue:142' }),
    at({ tab: 'tickets', goal: 'issue:142', agent: 'agent-7' }),
    at({ panel: 'faults' }),
    at({ panel: 'launch' }),
    at({ panel: { ask: 'esc-9' } }),
    at({ plan: 'plan-395' }),
    at({ retro: 'issue:142' }),
    at({ scratchpad: 'issue:142' }),
    at({ goal: 'issue:142', pr: 706 }),
    at({ tab: 'tickets', goal: 'issue:142', pr: 706, agent: 'agent-7' }),
    at({ hatch: 'pet_7f2a1c' }),
    at({ tab: 'pets', hatch: 'pet_7f2a1c' }),
    at({ tab: 'pets', petsBlended: true }),
    at({ tab: 'config' }),
    at({ tab: 'config', configTab: 'prompts', configGroup: 'Agents' }),
    at({ tab: 'insights' }),
    at({ goal: 'issue:142', goalOpen: ['signals'], goalShut: ['sequence'] }),
    at({ goal: 'issue:142', sheetEnvironment: 'acceptance' }),
    at({ tab: 'features' }),
    at({ tab: 'features', featureCard: 812 }),
    at({ tab: 'features', featureCard: 812, featureSort: 'spend', featurePrs: 'all' }),
    at({ tab: 'features', featureSort: 'moved' }),
    at({ tab: 'features', featurePrs: 'done' }),
    at({ tab: 'features', featureDensity: 'rows' }),
    at({ tab: 'features', featureDensity: 'brief', featureCard: 900 }),
  ];
  for (const place of places) assert.deepEqual(readPlace(placeQuery(place)), place, placeQuery(place));
});

test('every panel the type admits round-trips through the URL', () => {
  const source = readFileSync('web/src/cockpit/actions.ts', 'utf8');
  const declaration = /export type ConsolePanel =([\s\S]*?);/.exec(source)?.[1];
  assert.ok(declaration, 'ConsolePanel is declared where this test looks for it');
  const panels = [...declaration.matchAll(/'([a-z]+)'/g)].map((m) => m[1]!);
  assert.ok(panels.length >= 5, `found ${panels.length} panels, which is too few to be the real list`);
  for (const panel of panels) {
    const place = at({ panel: panel as Place['panel'] });
    assert.deepEqual(readPlace(placeQuery(place)), place, `panel=${panel} is dropped by readPlace`);
  }
});

test('every config section the type admits round-trips through the URL', () => {
  const source = readFileSync('web/src/cockpit/actions.ts', 'utf8');
  const declaration = /export type ConfigTab =([\s\S]*?);/.exec(source)?.[1];
  assert.ok(declaration, 'ConfigTab is declared where this test looks for it');
  const sections = [...declaration.matchAll(/'([a-z]+)'/g)].map((m) => m[1]!);
  assert.ok(sections.length >= 5, `found ${sections.length} sections, which is too few to be the real list`);
  for (const section of sections) {
    const place = at({ tab: 'config', configTab: section as Place['configTab'] });
    assert.deepEqual(readPlace(placeQuery(place)), place, `section=${section} is dropped by readPlace`);
  }
});

test('a saved link to a removed page lands on the surface that replaced it', () => {
  assert.equal(readPlace('?tab=overview').tab, 'home');
  assert.equal(readPlace('?tab=reviewers').tab, 'needs');
  for (const panel of ['signals', 'upnext']) {
    const place = readPlace(`?panel=${panel}`);
    assert.equal(place.tab, 'feed', `${panel} lands on the feed`);
    assert.equal(place.panel, null);
  }
});

test('a value that names no destination reads as Home', () => {
  assert.equal(readPlace('?tab=nowhere').tab, 'home');
  assert.equal(readPlace('?panel=nowhere').panel, null);
  assert.equal(readPlace('?tab=').tab, 'home');
  assert.equal(readPlace('?tab=needs').tab, 'needs', 'Needs you is a tab like any other');
});

test('an empty parameter is an absent one', () => {
  assert.deepEqual(readPlace('?goal=&agent=&plan=&pad=&ask='), NOWHERE);
});

test('a place has exactly one spelling', () => {
  const place = at({ tab: 'tickets', goal: 'issue:142', ticketView: 'card' });
  assert.equal(placeQuery(readPlace(placeQuery(place))), placeQuery(place));
});

test('a goal or a pull request is read under a tab that could have led to it', () => {
  for (const tab of ['insights', 'pets', 'config']) {
    assert.equal(readPlace(`?tab=${tab}&goal=issue:142`).tab, 'needs', `${tab} does not list goals`);
    assert.equal(readPlace(`?tab=${tab}&pr=706`).tab, 'needs', `${tab} does not list pull requests`);
  }
  for (const tab of ['home', 'tickets', 'features']) {
    assert.equal(readPlace(`?tab=${tab}&goal=issue:142`).tab, tab, `${tab} lists goals`);
  }
  assert.equal(readPlace('?tab=insights').tab, 'insights');
});

test('ids and refs survive encoding', () => {
  const place = at({ panel: { ask: 'esc:1&2=3' }, goal: 'issue:142' });
  assert.ok(!placeQuery(place).includes('&2=3'));
  assert.deepEqual(readPlace(placeQuery(place)), place);
});

test('a pull request page is a positive integer, or it is nowhere', () => {
  assert.deepEqual(readPlace('?pr=main'), NOWHERE);
  assert.deepEqual(readPlace('?pr=0'), NOWHERE);
  assert.deepEqual(readPlace('?pr=-3'), NOWHERE);
  assert.equal(readPlace('?pr=706').pr, 706);
  assert.equal(readPlace('?goal=issue:142&pr=706').goal, 'issue:142', 'the goal underneath survives');
});

test('a link to the deleted backlog tab lands on the tickets tab', () => {
  assert.equal(readPlace('?tab=backlog').tab, 'tickets');
  assert.equal(readPlace('?tab=backlog&collapsed=3').collapsed[0], 3, 'and keeps the rest of the place');
  assert.equal(readPlace('?tab=nonsense').tab, 'home', 'a tab that never existed is still the home tab');
});

test('a link to the retired work tab lands where its triage went', () => {
  assert.equal(readPlace('?tab=work').tab, 'tickets');
  assert.equal(readPlace('?tab=work&goal=issue:142').goal, 'issue:142', 'and keeps the rest of the place');
});

/* The vivarium panel is the Pets page now. → docs/spec/pets.md#the-pets-page */
test('a link to the retired vivarium panel lands on the Pets page', () => {
  assert.equal(readPlace('?panel=pets').tab, 'pets');
  assert.equal(readPlace('?panel=pets').panel, null, 'and opens no panel over it');
  assert.equal(readPlace('?panel=pets&hatch=pet_7f2a1c').hatch, 'pet_7f2a1c', 'and keeps the egg it was opening');
});

test('links to the retired obstacle, knowledge, findings and lessons surfaces land on the home tab', () => {
  for (const query of ['?tab=obstacles', '?tab=knowledge', '?panel=knowledge', '?panel=findings', '?panel=lessons']) {
    assert.equal(readPlace(query).tab, 'home', query);
    assert.equal(readPlace(query).panel, null, `${query} opens no panel`);
  }
  assert.equal(
    readPlace('?tab=obstacles&obs=obs_abc').goal,
    null,
    'an obstacle id names nothing any more, and is simply dropped',
  );
  assert.equal(
    readPlace('?panel=lessons&goal=issue:142').goal,
    'issue:142',
    'and keep the rest of the place they carried',
  );
});

test('the old open/closed state parameter reads as the tracking axis', () => {
  assert.equal(readPlace('?tab=tickets&state=open').ticketTracking, 'live');
  assert.equal(readPlace('?tab=tickets&state=open').ticketState, 'any');
  assert.equal(readPlace('?tab=tickets&state=closed').ticketTracking, 'frozen');
  assert.equal(readPlace('?tab=tickets&state=In%20Review').ticketState, 'In Review');
  assert.equal(readPlace('?tab=tickets').ticketTracking, 'live', 'and live is what a bare tab means');
});

test('folded features round-trip, deduplicated and sorted', () => {
  const place = at({ tab: 'tickets', collapsed: [12, 3] });
  assert.equal(placeQuery(place).includes('collapsed=3%2C12'), true);
  assert.deepEqual(readPlace(placeQuery(place)).collapsed, [3, 12]);
  assert.equal(placeQuery(at({ collapsed: [3, 12] })), placeQuery(at({ collapsed: [12, 3] })));
});

test('no folded feature writes no parameter', () => {
  assert.equal(placeQuery(at({ collapsed: [] })), '');
  assert.deepEqual(readPlace('?collapsed=').collapsed, []);
});

test('a goal opened onto Needs you shuts the layer it was opened from; elsewhere it leaves it', () => {
  const layered = { panel: 'faults' as const, agent: 'a1', retro: 'issue:1', scratchpad: 'issue:2' };
  const onNeeds = goalMove(at({ tab: 'needs', ...layered }), 'issue:988');
  assert.deepEqual(
    [onNeeds.panel, onNeeds.agent, onNeeds.retro, onNeeds.scratchpad],
    [null, null, null, null],
    'the page is drawn over Needs you, so nothing is left on top of it',
  );
  const onTickets = goalMove(at({ tab: 'tickets', ...layered }), 'issue:988');
  assert.equal(onTickets.panel, undefined, 'on Tickets the goal page replaces the tab and the panel stays');
});

test('a hand-edited fold list drops what is not an issue number', () => {
  assert.deepEqual(readPlace('?collapsed=4,abc,-1,0,4,7.5,9').collapsed, [4, 9]);
});

test('every ticket filter on the place is forwarded into the view model', () => {
  const place = readFileSync('web/src/cockpit/place.ts', 'utf8');
  const fields = [...place.matchAll(/^ {2}(ticket[A-Za-z]+):/gm)].map((m) => m[1]!);
  assert.ok(fields.length >= 6, `found ${fields.length} ticket filters, which is too few to be the real list`);
  const hook = readFileSync('web/src/cockpit/useCockpit.ts', 'utf8');
  for (const field of fields) {
    assert.ok(hook.includes(`${field}: place.${field},`), `${field} never reaches buildViewModel`);
  }
});

test('every feature field on the place is forwarded into the view model', () => {
  const place = readFileSync('web/src/cockpit/place.ts', 'utf8');
  const fields = [...new Set([...place.matchAll(/^ {2}(feature[A-Za-z]+):/gm)].map((m) => m[1]!))];
  assert.deepEqual(fields, [
    'featureCard',
    'featureSort',
    'featureDensity',
    'featureClosed',
    'featurePrs',
    'featureMode',
  ]);
  const hook = readFileSync('web/src/cockpit/useCockpit.ts', 'utf8');
  for (const field of fields) {
    assert.ok(hook.includes(`${field}: place.${field},`), `${field} never reaches buildViewModel`);
  }
});

test('the Features tab defaults are the absent values, and junk reads as them', () => {
  assert.equal(placeQuery(at({ tab: 'features' })), '?tab=features');
  assert.equal(placeQuery(at({ featureSort: 'wants-you', featurePrs: 'open', featureCard: null })), '');
  const junk = readPlace('?tab=features&card=abc&sort=alphabetical&prs=merged');
  assert.equal(junk.featureCard, null);
  assert.equal(junk.featureSort, 'wants-you');
  assert.equal(junk.featurePrs, 'open');
  assert.equal(readPlace('?tab=features&card=0').featureCard, null, 'a card is a positive integer');
  assert.equal(readPlace('?tab=features&card=-3').featureCard, null);
  assert.equal(readPlace('?tab=features&card=812').featureCard, 812);
  const tickets = readPlace('?tab=tickets&feature=812&order=cost&view=card');
  assert.equal(tickets.featureCard, null);
  assert.equal(tickets.featureSort, 'wants-you');
  assert.equal(readPlace('?tab=features&card=812&sort=spend').ticketFeature, null);
  assert.equal(readPlace('?tab=features&sort=spend').ticketOrder, 'added');
});

const facet = (state: string, count: number, live: number) => ({ state, count, live, pickup: false });

test('a state with nothing live widens the tracking axis, and a state with live rows does not', () => {
  assert.deepEqual(statePick(facet('Closed', 68, 0), 'live'), { state: 'Closed', tracking: 'any' });
  assert.deepEqual(statePick(facet('Active', 9, 9), 'live'), { state: 'Active' });
  assert.deepEqual(statePick(facet('Closed', 68, 0), 'frozen'), { state: 'Closed' });
  assert.deepEqual(statePick(null, 'any'), { state: 'any' });
});

test('the tab can name the state its tracking axis is widened for', () => {
  const states = [facet('Closed', 68, 0), facet('Active', 9, 9)];
  assert.equal(widenedFor('Closed', 'any', states)?.state, 'Closed', 'the pick that widened it is named');
  assert.equal(widenedFor('Active', 'any', states), null, 'a state with live rows never widened anything');
  assert.equal(widenedFor('Closed', 'live', states), null, 'and a narrowed axis is not a widened one');
  assert.equal(widenedFor('any', 'any', states), null, 'nor is the whole history with no state picked');
  assert.equal(widenedFor('Closed', 'any', []), null, 'a state the facets do not know is left alone');
});

test('the way back out of a widening is the view the tab lands on', () => {
  assert.deepEqual(LIVE_WORK, { tracking: 'live', state: 'any' });
  assert.deepEqual({ ...NOWHERE, ticketTracking: LIVE_WORK.tracking, ticketState: LIVE_WORK.state }, NOWHERE);
  const back = { ...at({ tab: 'tickets' }), ticketTracking: LIVE_WORK.tracking, ticketState: LIVE_WORK.state };
  assert.equal(placeQuery(back), '?tab=tickets', 'and it is the bare tab, not a second spelling of it');
});

test('the tickets panel reads the widening back and offers the way out of it', () => {
  const panel = readFileSync('web/src/components/TicketsPanel.tsx', 'utf8');
  assert.match(panel, /widenedFor\(query\.state, query\.tracking, states\)/);
  assert.match(panel, /onQuery\(LIVE_WORK\)/);
  assert.match(panel, /className="tickets-widened"/);
});

test('the table is the default view, so it costs no query parameter', () => {
  assert.equal(placeQuery(at({ tab: 'tickets' })), '?tab=tickets');
  assert.equal(readPlace('?tab=tickets').ticketView, 'table');
  assert.equal(readPlace('?tab=tickets&view=kanban').ticketView, 'table');
});

test('hidden columns are the exception, so an untouched board is a bare URL', () => {
  assert.equal(placeQuery(at({ tab: 'tickets', ticketView: 'card' })), '?tab=tickets&layout=card');
  assert.deepEqual(readPlace('?tab=tickets').ticketColumns, []);
});

test('hidden columns have one spelling, so hiding A then B is not a second place', () => {
  const one = placeQuery(at({ tab: 'tickets', ticketColumns: ['Removed', 'Closed'] }));
  const other = placeQuery(at({ tab: 'tickets', ticketColumns: ['Closed', 'Removed'] }));
  assert.equal(one, other, 'sorted on the way out, or the two would push a history entry going nowhere');
  assert.deepEqual(readPlace(one).ticketColumns, ['Closed', 'Removed']);
});

test('a blank entry in the hidden list is dropped rather than hiding a nameless column', () => {
  assert.deepEqual(readPlace('?tab=tickets&hide=Closed,,%20%20,Removed').ticketColumns, ['Closed', 'Removed']);
});

test('every foldable goal section round-trips, opened or folded', () => {
  for (const section of GOAL_SECTIONS) {
    const opened = at({ goal: 'issue:142', goalOpen: [section] });
    assert.deepEqual(readPlace(placeQuery(opened)), opened, section);
    const folded = at({ goal: 'issue:142', goalShut: [section] });
    assert.deepEqual(readPlace(placeQuery(folded)), folded, section);
  }
});

test('every pane of the goal page round-trips, and the rule\u2019s own landing is a bare URL', () => {
  for (const pane of GOAL_TABS) {
    const at_ = at({ goal: 'issue:142', goalTab: pane });
    assert.deepEqual(readPlace(placeQuery(at_)), at_, pane);
  }
  assert.equal(placeQuery(at({ goal: 'issue:142' })), '?goal=issue%3A142', 'no pick is not a place');
  assert.equal(readPlace('?goal=issue:142&pane=nowhere').goalTab, null, 'a pane nobody drew hands it back to the rule');
});

test('a pane and its folds belong to the goal they were picked on, and do not follow you to the next', () => {
  const reading = at({ goal: 'issue:142', goalTab: 'close', goalOpen: ['sequence'], goalShut: ['signals'] });

  const same = goalMove(reading, 'issue:142');
  assert.equal(same.goalTab, undefined, 'staying on the goal leaves the pane the operator picked alone');
  assert.equal(same.goalOpen, undefined);

  const next = goalMove(reading, 'issue:988');
  assert.equal(next.goalTab, null, 'the next goal lands where its own lifecycle rule says');
  assert.deepEqual(next.goalOpen, []);
  assert.deepEqual(next.goalShut, []);
  assert.equal(next.goal, 'issue:988');
  assert.equal(next.supervisorSession, null, 'a session read belongs to its own goal');

  assert.deepEqual(goalMove(reading, null), { goal: null, pr: null }, 'closing a goal page changes nothing else');
});

test('a hand-edited fold list drops a section that does not exist', () => {
  const place = readPlace('?goal=issue:142&open=sequence,nonesuch&shut=signals,nonesuch');
  assert.deepEqual(place.goalOpen, ['sequence']);
  assert.deepEqual(place.goalShut, ['signals']);
});

/* Insights is one page with no window and no scope, so a link saved from the
   tabs it replaced lands on that page. → docs/spec/insights.md#the-page */
test('an old Insights link lands on the one page and writes none of its old parameters', () => {
  for (const search of [
    '?tab=insights&view=causes',
    '?tab=insights&view=trend&step=pr-review-comment',
    '?tab=insights&win=24h',
    '?tab=insights&project=acme-api',
    '?tab=insights&view=pool',
    '?tab=insights&scope=project',
  ]) {
    const place = readPlace(search);
    assert.equal(place.tab, 'insights', search);
    assert.equal(placeQuery(place), '?tab=insights', search);
  }
});

test('Insights read across the pool is a place, kept in the address and dropped back to this fleet by default', () => {
  const pool = readPlace('?tab=insights&scope=pool&step=pr-review-comment');
  assert.equal(pool.insightsScope, 'pool');
  assert.equal(placeQuery(pool), '?tab=insights&scope=pool');
  assert.equal(readPlace('?tab=insights').insightsScope, 'fleet');
});

/* Insights' landing, a question's drill-down and a kind's page are places, so the back button and a
   saved link land where they were. → docs/spec/insights.md#the-page */
test('an Insights question and kind of work are places, from closed lists, dropped back to the landing by default', () => {
  const question = readPlace('?tab=insights&q=done_right');
  assert.equal(question.insightsQuestion, 'done_right');
  assert.equal(question.insightsKind, null);
  assert.equal(placeQuery(question), '?tab=insights&q=done_right');
  const kind = readPlace('?tab=insights&kind=tech_debt&scope=pool');
  assert.equal(kind.insightsKind, 'tech_debt');
  assert.equal(placeQuery(kind), '?tab=insights&scope=pool&kind=tech_debt');
  for (const search of ['?tab=insights', '?tab=insights&q=everything', '?tab=insights&kind=rework']) {
    const place = readPlace(search);
    assert.equal(place.insightsQuestion, null, search);
    assert.equal(place.insightsKind, null, search);
    assert.equal(placeQuery(place), '?tab=insights', search);
  }
});

test('the Tickets layout survives a move to Insights', () => {
  const place = at({ tab: 'insights', ticketView: 'card' });
  const back = readPlace(placeQuery(place));
  assert.equal(back.tab, 'insights');
  assert.equal(back.ticketView, 'card');
});

test('a saved link to the retired Work tab lands on Needs you, whose line took its place', () => {
  assert.equal(readPlace('?tab=inflight&row=issue:390&later=1').tab, 'needs');
});

test('one drawer at a time: opening one shuts the others', () => {
  const open = { ...NOWHERE, agent: 'agent-1', retro: 'issue:1', scratchpad: 'issue:1' };
  assert.deepEqual({ ...open, ...openDrawer({ scratchpad: 'issue:2' }) }, { ...NOWHERE, scratchpad: 'issue:2' });
  assert.equal({ ...open, ...openDrawer({ agent: 'agent-2' }) }.retro, null);
});

test('a panel and the plan are pages, so moving to another page leaves them', () => {
  const cleared = { panel: null, plan: null, planRegroup: false };
  assert.deepEqual(leavesPanel({ tab: 'prs' }), { ...cleared, tab: 'prs' });
  assert.deepEqual(leavesPanel({ goal: 'issue:1' }), { ...cleared, goal: 'issue:1' });
  assert.deepEqual(leavesPanel({ pr: 4 }), { ...cleared, pr: 4 });
  assert.deepEqual(leavesPanel({ panel: 'faults' }), { ...cleared, panel: 'faults' }, 'a panel leaves the plan');
  assert.deepEqual(leavesPanel({ plan: 'plan-1' }), { ...cleared, plan: 'plan-1' }, 'the plan leaves a panel');
  assert.deepEqual(leavesPanel({ panel: { ask: 'a' } }), { panel: { ask: 'a' } }, 'an ask is a modal, not a move');
  assert.deepEqual(
    leavesPanel({ goal: 'issue:1', panel: { ask: 'a' } }),
    { ...cleared, goal: 'issue:1', panel: { ask: 'a' } },
    'a move that names its ask keeps it',
  );
  assert.deepEqual(leavesPanel({ agent: 'agent-1' }), { agent: 'agent-1' }, 'a drawer is not a move');
});
