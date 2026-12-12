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
  supervisorTree,
  transcriptTurns,
  waitingOffers,
  wakeGroups,
  wakeQueue,
  type SupervisorNode,
} from '../web/src/view/orchestrator.js';
import type { CockpitDecision, SupervisorSection } from '../web/src/types.js';
import { buildFixtureState } from './support/cockpitFixtures.js';
import { fixtureOrchestration, fixtureSupervisorGoal, fixtureSupervisorSection } from './support/supervisorFixtures.js';
import { decode } from './support/html.js';

const { OrchestratorPage } = await import('../web/src/components/OrchestratorPage.js');
const { NeedsYouPage } = await import('../web/src/console/NeedsYouPage.js');
const { SourcesPage } = await import('../web/src/components/SourcesPage.js');
const { HomePage } = await import('../web/src/components/HomePage.js');
const { homeAttention } = await import('../web/src/view/home.js');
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
  const place = readPlace('?tab=feed&ov=feed&oc=cycle-9&sv=transcript&ss=abc&fgoal=12');
  assert.equal(place.orchView, 'feed');
  assert.equal(place.orchCycle, 'cycle-9');
  assert.equal(place.supervisorView, 'transcript');
  assert.equal(place.supervisorSession, 'abc');
  assert.equal(place.feedGoal, 12);
  assert.deepEqual(readPlace(placeQuery(place).slice(1)), place);
  assert.equal(readPlace('?ov=nonsense&sv=nonsense').orchView, 'cycles');
  assert.equal(readPlace('?ov=nonsense&sv=nonsense').supervisorView, 'wakes');
  assert.equal(placeQuery({ ...NOWHERE, tab: 'feed' }), '?tab=feed');
  assert.equal(readPlace('?tab=feed&fgoal=0').feedGoal, 0, 'the fleet is a supervisor to open');
  assert.equal(readPlace('?tab=feed&fgoal=-3').feedGoal, -3, 'and so is a module');
  assert.equal(readPlace('?tab=feed').feedGoal, null);
});

test('a saved link to a view that left the Orchestrator tab lands where it went', () => {
  assert.deepEqual(
    [readPlace('?tab=feed&ov=signals').tab, readPlace('?tab=feed&ov=signals').sourceView],
    ['inbox', 'signals'],
  );
  assert.equal(readPlace('?tab=feed&ov=reads').sourceView, 'reads');
  assert.equal(readPlace('?tab=feed&ov=standup').tab, 'home');
  assert.equal(readPlace('?tab=feed&ov=supervisors').tab, 'feed');
  assert.equal(readPlace('?tab=feed&ov=supervisors').orchView, 'cycles');
  const sources = readPlace('?tab=inbox&src=reads');
  assert.deepEqual(readPlace(placeQuery(sources).slice(1)), sources);
});

test('the supervisors read as the team: modules over features over goals, each showing the worst below it', () => {
  const section = fixtureSupervisorSection(NOW);
  const tree = supervisorTree(section);
  const placed = new Set<number>();
  const walk = (nodes: readonly SupervisorNode[]): void => {
    for (const n of nodes) {
      placed.add(n.line.goal);
      walk(n.children);
    }
  };
  walk(tree.modules);
  walk(tree.loose);
  for (const s of [...section.supervisors, ...section.features, ...section.modules])
    assert.ok(placed.has(s.goal), `supervisor ${s.goal} is somewhere in the tree`);
  for (const m of tree.modules)
    for (const f of m.children) {
      assert.equal(f.kind, 'feature');
      for (const g of f.children) assert.equal(g.kind, 'goal');
    }

  const failing = {
    ...section,
    modules: section.modules.map((m) => ({ ...m, failedWakes: 0, status: 'idle' as const, queuedEvents: 0 })),
    features: section.features.map((f) => ({ ...f, failedWakes: 0, status: 'idle' as const, queuedEvents: 0 })),
    supervisors: section.supervisors.map((g) => ({ ...g, status: 'idle' as const, queuedEvents: 0, failedWakes: 0 })),
  };
  const goal = failing.features[0]?.goals.find((g) => failing.supervisors.some((s) => s.goal === g));
  assert.ok(goal !== undefined, 'the fixture has a goal under a feature');
  failing.supervisors = failing.supervisors.map((g) => (g.goal === goal ? { ...g, failedWakes: 1 } : g));
  const again = supervisorTree(failing);
  const feature = [...again.modules.flatMap((m) => m.children), ...again.loose].find((n) =>
    n.children.some((c) => c.line.goal === goal),
  );
  assert.equal(feature?.state, 'failing', 'a failing goal shows on its feature');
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

  assert.ok(cycles.includes('aria-label="Supervisors"'), 'the owner tree stands beside every view');
  assert.ok(cycles.includes('All supervisors') && cycles.includes('The fleet'));
  const tree = cycles.slice(cycles.indexOf('aria-label="Supervisors"'));
  assert.ok(tree.indexOf('#395') < tree.indexOf('#364'), 'a failing supervisor before an idle one');

  const one = render(createElement(OrchestratorPage, { view: view({ feedGoal: 364 }), actions }));
  assert.ok(one.includes('Transcript') && one.includes('session turn'), 'one supervisor opens its card');
  assert.ok(!one.includes('Recent cycles'));

  const fleet = render(createElement(OrchestratorPage, { view: view({ feedGoal: 0 }), actions }));
  assert.ok(fleet.includes('<strong>The fleet</strong>'));

  const feed = render(createElement(OrchestratorPage, { view: view({ orchView: 'feed' }), actions }));
  assert.ok(feed.includes('Every supervisor decision as it is written'));
  for (const gone of ['Standup', 'Signals', 'Reads'])
    assert.ok(!feed.includes(`>${gone}<`), `${gone} is no longer a view of the tab`);
});

test('the Sources tab holds the inbox, the signals and the reads', () => {
  const html = render(createElement(SourcesPage, { view: view({ tab: 'inbox', sourceView: 'signals' }), actions }));
  assert.ok(html.includes('<h1 class="pg-title">Sources</h1>'));
  for (const label of ['Signals', 'Reads']) assert.ok(html.includes(`>${label}<`), `${label} is a view of Sources`);
});

test('Needs you leads with the orchestrator strip and lists what is coming up', () => {
  const html = render(createElement(NeedsYouPage, { view: view({ tab: 'needs' }), actions }));
  assert.ok(html.includes('aria-label="The orchestrator"'));
  assert.ok(html.includes('Offered, not picked'));
  assert.ok(html.includes('Coming up'));
  assert.ok(html.includes('Check the payment client’s CI once the rerun lands'));
});

test('Home leads with what to look at first, then the standup, the glance and the insights', () => {
  const html = render(createElement(HomePage, { view: view({ tab: 'home' }), actions }));
  assert.ok(html.includes('<h1 class="pg-title">Home</h1>'));
  for (const head of ['Look at these first', 'Today’s standup', 'At a glance', 'What should you change?'])
    assert.ok(html.includes(head), `${head} is on Home`);
  assert.equal(readPlace('').tab, 'home', 'the cockpit opens on Home');
});

test('Home’s attention list puts a failing supervisor first and never runs past five', () => {
  const v = view({ tab: 'home' });
  const section = fixtureSupervisorSection(NOW);
  const failing = {
    ...section,
    supervisors: section.supervisors.map((l, i) => (i === 0 ? { ...l, failedWakes: 2 } : l)),
  };
  const items = homeAttention(v.needsYou, failing);
  assert.ok(items.length <= 5);
  const urgent = v.needsYou.filter((r) => items.some((i) => i.key === `ask:${r.id}`)).length;
  assert.equal(items[urgent]?.label, 'wakes failing');
  if (items.some((i) => i.open.kind === 'needs'))
    assert.equal(items.at(-1)?.open.kind, 'needs', 'the rest of the queue is one line, last');
});
