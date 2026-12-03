import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NOWHERE, placeQuery, readPlace } from '../web/src/cockpit/place.js';
import type { CockpitActions } from '../web/src/cockpit/actions.js';
import { buildViewModel, type CockpitView } from '../web/src/view/viewModel.js';
import {
  cacheHitRate,
  cycleSummaries,
  transcriptTurns,
  waitingOffers,
  wakeGroups,
  wakeQueue,
} from '../web/src/view/orchestrator.js';
import type { CockpitDecision, SupervisorSection } from '../web/src/types.js';
import { buildFixtureState } from './support/cockpitFixtures.js';
import { fixtureOrchestration, fixtureSupervisorGoal, fixtureSupervisorSection } from './support/supervisorFixtures.js';
import { decode } from './support/html.js';

const { OrchestratorPage } = await import('../web/src/components/OrchestratorPage.js');
const { NeedsYouPage } = await import('../web/src/console/NeedsYouPage.js');
const { RefLinks } = await import('../web/src/components/refs.js');

const NOW = Date.parse('2026-12-02T12:00:00.000Z');

function view(over: Partial<Parameters<typeof buildViewModel>[0]> = {}): CockpitView {
  const state = buildFixtureState();
  const extra = fixtureOrchestration(NOW);
  return buildViewModel({
    state: {
      ...state,
      supervisor: fixtureSupervisorSection(NOW),
      decisions: [...extra.decisions, ...state.decisions],
      upcoming: state.upcoming === null ? null : { ...state.upcoming, offered: extra.offered },
    },
    now: NOW,
    connected: true,
    setup: null,
    selected: null,
    lastPulseAt: NOW,
    viewingPlan: null,
    viewingRetro: null,
    hatching: null,
    viewingScratchpad: null,
    insightsView: 'economics',
    insightsWindow: '7d',
    selectedGoal: null,
    consolePanel: null,
    tab: 'feed',
    ...over,
  });
}

const actions = new Proxy({}, { get: () => () => undefined }) as CockpitActions;

const render = (element: ReturnType<typeof createElement>): string =>
  decode(
    renderToStaticMarkup(
      createElement(RefLinks, {
        refUrls: {},
        openGoal: () => undefined,
        hasGoal: () => true,
        openPr: () => undefined,
        hasPr: () => false,
        children: element,
      }),
    ),
  );

test('the orchestrator’s and the supervisor’s views live in the address, and a default writes nothing', () => {
  const place = readPlace('?tab=feed&ov=supervisors&oc=cycle-9&sv=transcript&ss=abc&fgoal=12');
  assert.equal(place.orchView, 'supervisors');
  assert.equal(place.orchCycle, 'cycle-9');
  assert.equal(place.supervisorView, 'transcript');
  assert.equal(place.supervisorSession, 'abc');
  assert.equal(place.feedGoal, 12);
  assert.deepEqual(readPlace(placeQuery(place).slice(1)), place);
  assert.equal(readPlace('?ov=nonsense&sv=nonsense').orchView, 'cycles');
  assert.equal(readPlace('?ov=nonsense&sv=nonsense').supervisorView, 'wakes');
  assert.equal(placeQuery({ ...NOWHERE, tab: 'feed' }), '?tab=feed');
});

const decision = (id: string, cycleId: string, at: string, outcome: CockpitDecision['outcome']): CockpitDecision => ({
  id,
  cycleId,
  action: { type: 'no_op', reason: id },
  subjectRef: null,
  outcome,
  detail: '',
  rule: null,
  admission: null,
  createdAt: at,
});

test('the decision log reads as cycles, newest first, each counting what it did', () => {
  const cycles = cycleSummaries([
    decision('a', 'c1', '2026-01-01T00:00:01Z', 'executed'),
    decision('b', 'c2', '2026-01-01T00:01:00Z', 'deferred'),
    decision('c', 'c1', '2026-01-01T00:00:00Z', 'skipped'),
  ]);
  assert.deepEqual(
    cycles.map((c) => [c.cycleId, c.executed, c.deferred, c.skipped]),
    [
      ['c2', 0, 1, 0],
      ['c1', 1, 0, 1],
    ],
  );
  assert.deepEqual(
    cycles[1]?.decisions.map((d) => d.id),
    ['c', 'a'],
    'oldest first within a cycle',
  );
});

test('offers wait longest first, and the wake queue names only supervisors awake or with news', () => {
  const offers = waitingOffers(fixtureOrchestration(NOW).offered);
  assert.deepEqual(
    offers.map((o) => o.goal),
    [395, 390, 364],
  );
  const section: SupervisorSection = fixtureSupervisorSection(NOW);
  assert.deepEqual(
    wakeQueue(section).map((r) => [r.goal, r.state]),
    [
      [390, 'waking'],
      [395, 'failing'],
    ],
  );
  const overBudget = {
    ...section,
    supervisors: section.supervisors.map((s) => (s.goal === 395 ? { ...s, failedWakes: 0 } : s)),
  };
  assert.deepEqual(
    wakeQueue(overBudget).map((r) => [r.goal, r.state]),
    [
      [390, 'waking'],
      [395, 'over-budget'],
    ],
  );
});

test('a goal’s rows group by wake, and a transcript cuts into turns at each wake message', () => {
  const payload = fixtureSupervisorGoal(NOW, 364);
  const groups = wakeGroups(payload.feed, payload.wakes);
  assert.equal(groups[0]?.wakeId, 'wake-364-b');
  assert.ok(groups[0]?.wake !== null, 'the wake record is joined to its rows');
  assert.ok(groups.every((g) => g.rows.every((r, i) => i === 0 || r.id > g.rows[i - 1]!.id)));
  assert.ok((cacheHitRate(payload.wakes) ?? 0) > 0);

  const turns = transcriptTurns([
    { at: 'a', role: 'assistant', text: 'before any wake' },
    { at: 'b', role: 'wake', text: 'w1' },
    { at: 'b', role: 'tool_call', text: '{}', usage: { input: 100, cacheRead: 80, cacheCreation: 0, output: 5 } },
    { at: 'c', role: 'wake', text: 'w2' },
  ]);
  assert.deepEqual(
    turns.map((t) => [t.index, t.entries.length, t.input, t.context]),
    [
      [1, 1, 0, null],
      [2, 2, 100, 105],
      [3, 1, 0, null],
    ],
  );
});

test('the Orchestrator tab draws its readings and each view', () => {
  const cycles = render(createElement(OrchestratorPage, { view: view(), actions }));
  for (const words of ['Worker slots', 'Recent cycles', 'cycle-104', 'Up next', 'Offered, not picked', 'Wake queue'])
    assert.ok(cycles.includes(words), `${words} is missing from Cycles`);
  assert.ok(cycles.includes('Reply to the reviewer on PR #426'));

  const sups = render(createElement(OrchestratorPage, { view: view({ orchView: 'supervisors' }), actions }));
  assert.ok(sups.includes('Transcript') && sups.includes('session turn'));
  assert.ok(sups.indexOf('The fleet') < sups.indexOf('#395'), 'the fleet supervisor comes first');
  const goals = sups.slice(sups.indexOf('</article>', sups.indexOf('The fleet')));
  assert.ok(goals.indexOf('#395') < goals.indexOf('#364'), 'then a failing supervisor');

  const feed = render(createElement(OrchestratorPage, { view: view({ orchView: 'feed' }), actions }));
  assert.ok(feed.includes('Every supervisor decision as it is written'));
});

test('Needs you leads with the orchestrator strip and lists what is coming up', () => {
  const html = render(createElement(NeedsYouPage, { view: view({ tab: 'needs' }), actions }));
  assert.ok(html.includes('aria-label="The orchestrator"'));
  assert.ok(html.includes('Offered, not picked'));
  assert.ok(html.includes('Coming up'));
  assert.ok(html.includes('Check the payment client’s CI once the rerun lands'));
});
