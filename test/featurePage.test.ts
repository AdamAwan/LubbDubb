import { test } from 'node:test';
import assert from 'node:assert/strict';
import type {
  FeatureChildRow,
  FeatureProgress,
  FeatureProgressStory,
  OutcomeNode,
  OutcomesPage,
  SignalsPage,
  WatchPayload,
} from '../web/src/types.js';
import { featureRoute, featureSignals, featureWaves, featureWatch, featureWhy } from '../web/src/view/featurePage.js';

// → docs/spec/cockpit.md#the-feature-page

type Part = FeatureProgressStory['parts'][number];

function part(slug: string, state: Part['state']): Part {
  return { slug, title: slug, state, prNumber: null, dependsOn: [], visible: null, flag: null };
}

function story(number: number, wave: number, parts: Part[]): FeatureProgressStory {
  return { number, title: `story ${number}`, wave, waitsOn: [], plan: 'active', parts, reach: [] };
}

function progress(stories: FeatureProgressStory[], firstVisibleStory: number | null = null): FeatureProgress {
  return {
    number: 10,
    stories,
    holds: [],
    fleet: { cap: 1, running: 0, paused: false, fiveHourUsed: null, sevenDayUsed: null },
    firstVisible:
      firstVisibleStory === null
        ? null
        : { story: firstVisibleStory, part: 'a', title: 'a', visible: 'a box', flag: null, state: 'pending', ahead: 1 },
    noAccount: null,
  };
}

function child(number: number, standing: FeatureChildRow['standing']): FeatureChildRow {
  return {
    number,
    title: `child ${number}`,
    issueType: null,
    standing,
    outcome: null,
    workItemState: null,
    costUsd: null,
    changedAt: '2026-01-01T00:00:00Z',
  };
}

test('the route orders stops by wave, reads each from its parts, and marks the first change users see', () => {
  const stops = featureRoute(
    progress(
      [
        story(3, 1, [part('a', 'pending')]),
        story(1, 0, [part('a', 'merged'), part('b', 'retired')]),
        story(2, 0, [part('a', 'merged'), part('b', 'working')]),
        story(4, 1, [part('a', 'blocked')]),
      ],
      3,
    ),
    [],
    [],
  );
  assert.deepEqual(
    stops.map((s) => [s.number, s.state, s.usersSee]),
    [
      [1, 'done', false],
      [2, 'here', false],
      [3, 'ahead', true],
      [4, 'stuck', false],
    ],
  );
});

test('a stop with no parts is read from its standing on the board', () => {
  const stops = featureRoute(
    progress([story(5, 0, []), story(6, 0, [])]),
    [child(5, 'delivered'), child(6, 'fellShort')],
    [],
  );
  assert.deepEqual(
    stops.map((s) => s.state),
    ['done', 'stuck'],
  );
});

test('without the progress read the route is the board children, and each ask is numbered as Needs you lists it', () => {
  const stops = featureRoute(null, [child(7, 'inFlight'), child(8, 'queued')], [8, null, 7, 8]);
  assert.deepEqual(
    stops.map((s) => [s.number, s.state, s.asks]),
    [
      [7, 'here', [3]],
      [8, 'ahead', [1, 4]],
    ],
  );
});

test('the watch keeps only this Feature’s reads and stories, readings oldest first', () => {
  const reading = (id: number, at: string): WatchPayload['features'][number]['reads'][number]['readings'][number] => ({
    id,
    at,
    verdict: 'pass',
    seen: null,
    summary: `r${id}`,
  });
  const goal = (n: number, feature: number | null, started: string | null): WatchPayload['goals'][number] => ({
    goal: n,
    feature,
    status: 'idle',
    watchStartedAt: started,
    watchLimitAt: null,
    mergedAt: null,
    arrivals: [],
    proofPlan: null,
    evidence: [],
    timers: [],
    verdict: null,
  });
  const watch: WatchPayload = {
    featureWindowMs: 0,
    features: [
      {
        feature: 10,
        reads: [
          {
            id: 1,
            label: 'errors',
            reason: 'why',
            everyMinutes: 60,
            handedFrom: null,
            readings: [reading(2, '2026-01-02'), reading(1, '2026-01-01')],
          },
        ],
      },
      { feature: 11, reads: [] },
    ],
    goals: [goal(20, 10, '2026-01-01'), goal(21, 10, null), goal(22, 11, '2026-01-01')],
  };
  const seen = featureWatch(watch, 10);
  assert.equal(seen.reads.length, 1);
  assert.deepEqual(
    seen.reads[0]?.trail.map((r) => r.id),
    [1, 2],
  );
  assert.equal(seen.reads[0]?.latest?.id, 2);
  assert.deepEqual(seen.goals, [{ goal: 20, watching: true, verdict: null }]);
});

test('a signal is shown only by the entries it wrote for this Feature', () => {
  const page: SignalsPage = {
    available: true,
    refreshes: [],
    signals: [
      {
        name: 'sales',
        summary: 'fleet-wide headline',
        entries: [
          { feature: 10, module: null, summary: 'about ten' },
          { feature: null, module: null, summary: 'about nothing' },
        ],
        fetchedAt: '2026-01-01',
        freshUntil: '2026-01-02',
        refreshId: 'r',
        stale: true,
        script: null,
      },
    ],
  };
  assert.deepEqual(featureSignals(page, 10), [
    { name: 'sales', summary: 'about ten', stale: true, fetchedAt: '2026-01-01' },
  ]);
});

function node(id: string, kind: OutcomeNode['kind'], parent: string | null, tickets: number[] = []): OutcomeNode {
  return {
    id,
    kind,
    label: null,
    title: id,
    parents: parent === null ? [] : [{ id: parent, fit: null }],
    tickets: tickets.map((number) => ({
      number,
      level: null,
      title: null,
      state: null,
      url: null,
      covers: 0,
      module: null,
    })),
    metric: null,
    status: null,
    link: null,
    updated: null,
    files: 1,
  };
}

function outcomes(nodes: OutcomeNode[]): OutcomesPage {
  return {
    status: 'answered',
    detail: null,
    readAt: null,
    seen: null,
    dropped: 0,
    nodes,
    trees: [],
    loose: [],
    gaps: [],
  };
}

test('why walks a linked node up to its outcome, and the topmost of a chain that links twice stands for both', () => {
  const page = outcomes([
    node('o', 'outcome', null),
    node('op', 'opportunity', 'o'),
    node('s', 'solution', 'op', [10]),
    node('x', 'experiment', 's', [12]),
    node('loose', 'solution', null, [12]),
    node('other', 'solution', 'op', [99]),
  ]);
  const whys = featureWhy(page, 10, [12]);
  assert.deepEqual(
    whys.map((w) => [w.outcome?.id ?? null, w.path.map((n) => n.id)]),
    [
      ['o', ['op', 's']],
      [null, ['loose']],
    ],
  );
});

test('the route gathers its stops into waves, each read from the stories worked side by side in it', () => {
  const waves = featureWaves(
    featureRoute(
      progress([
        story(1, 0, [part('a', 'merged')]),
        story(2, 0, [part('a', 'merged')]),
        story(3, 1, [part('a', 'merged')]),
        story(4, 1, [part('a', 'pending')]),
        story(5, 2, [part('a', 'pending')]),
        story(6, 2, [part('a', 'blocked')]),
        story(7, 3, [part('a', 'pending')]),
      ]),
      [],
      [],
    ),
  );
  assert.deepEqual(
    waves.map((w) => [w.wave, w.state, w.done, w.stations.map((s) => s.number)]),
    [
      [0, 'done', 2, [1, 2]],
      [1, 'here', 1, [3, 4]],
      [2, 'stuck', 0, [5, 6]],
      [3, 'ahead', 0, [7]],
    ],
  );
});
