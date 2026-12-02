import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStateView, buildViewModel, nextPulseIn, withLiveness } from '../web/src/view/viewModel.js';
import { LiveFeed } from '../web/src/cockpit/liveFeed.js';
import { RefreshOrder } from '../web/src/cockpit/refreshOrder.js';
import type { AppState, Agent } from '../web/src/types.js';

const AGENT = (over: Partial<Agent>): Agent =>
  ({ id: 'a1', status: 'running', taskId: 't1', startedAt: '2026-01-01T00:00:00.000Z', ...over }) as Agent;

function stateWith(over: Partial<AppState>): AppState {
  return {
    config: { heartbeatIntervalMs: 60_000 },
    control: { cap: 4, paused: false },
    agents: [],
    parkedOnLimit: [],
    stallParks: [],
    agentProgress: [],
    tasks: [],
    escalations: [],
    decisions: [],
    errors: [],
    worldEvents: [],
    dispatchRules: [],
    jobs: [],
    world: { pullRequests: [], issues: [] },
    build: {
      state: 'current',
      label: 'current',
      live: 0,
      upgradable: false,
      blocked: 'this build is current — there is nothing to take',
      supervised: true,
      standing: {
        head: 'abc1234',
        upstream: 'abc1234',
        behind: 0,
        ahead: 0,
        commits: [],
        dirty: false,
        branch: 'main',
        checkedAt: '2026-01-01T00:00:00.000Z',
        unavailable: null,
      },
      intent: { state: 'idle', targetSha: null, requestedAt: null, pausedByDrain: false },
      project: null,
      projectPull: { can: false, blocked: 'no project checkout is being watched' },
      projectAutoPull: true,
      snoozedUntil: { upgrade: null, projectPull: null },
    },
    ...over,
  } as unknown as AppState;
}

type Inputs = Parameters<typeof buildViewModel>[0];

function inputsFor(state: AppState, over: Partial<Inputs> = {}): Inputs {
  return {
    state,
    now: 1_000_000,
    connected: true,
    setup: null,
    selected: null,
    lastPulseAt: 1_000_000,
    viewingPlan: null,
    viewingRetro: null,
    hatching: null,
    viewingScratchpad: null,
    insightsView: 'economics',
    insightsWindow: '7d',
    selectedGoal: null,
    consolePanel: null,
    tab: 'overview',
    ...over,
  };
}

function build(state: AppState, over: Partial<Inputs> = {}) {
  return buildViewModel(inputsFor(state, over));
}

test('live and past split on the agent statuses that mean a process exists', () => {
  const state = stateWith({
    agents: [
      AGENT({ id: 'starting', status: 'starting' }),
      AGENT({ id: 'running', status: 'running' }),
      AGENT({ id: 'waiting', status: 'waiting' }),
      AGENT({ id: 'done', status: 'done' }),
      AGENT({ id: 'crashed', status: 'crashed' }),
    ],
  });
  const view = build(state);
  assert.deepEqual(
    view.live.map((a) => a.id),
    ['starting', 'running', 'waiting'],
  );
  assert.deepEqual(
    view.past.map((a) => a.id),
    ['done', 'crashed'],
  );
});

test('outstanding recovery decisions hold the pulse', () => {
  assert.equal(build(stateWith({})).pulseHeld, false);
  const held = build(stateWith({ recovery: [{ agentId: 'a1' }] as never }));
  assert.equal(held.pulseHeld, true);
});

test('the heartbeat counts down within the interval and wraps', () => {
  assert.equal(nextPulseIn(60_000, 1_000_000, 1_000_000), 60);
  assert.equal(nextPulseIn(60_000, 1_000_000, 1_030_000), 30);
  const overdue = nextPulseIn(60_000, 1_000_000, 1_150_000);
  assert.ok(overdue > 0 && overdue <= 60);
});

test('the clock, the connection and the last pulse are laid over the state view, which they never rebuild', () => {
  const state = stateWith({ agents: [AGENT({ id: 'a1' })] });
  const base = buildStateView(inputsFor(state));
  const early = withLiveness(base, { now: 1_000_000, connected: true, lastPulseAt: 1_000_000 });
  const later = withLiveness(base, { now: 1_060_000, connected: false, lastPulseAt: 1_050_000 });
  assert.equal(early.now, 1_000_000);
  assert.equal(later.now, 1_060_000);
  assert.equal(later.connected, false);
  assert.equal(later.lastPulseAt, 1_050_000);
  assert.equal(later.live, early.live, 'a tick carries the same derived rows, so a memo keyed on them holds');
  assert.equal(later.needsYou, early.needsYou);
  assert.equal(later.upNext, early.upNext);
});

test('flags group by agent, and an agent with none is absent', () => {
  const state = stateWith({
    agents: [AGENT({ id: 'a1' }), AGENT({ id: 'a2' })],
    flags: [
      { agentId: 'a1', ref: 'x' },
      { agentId: 'a1', ref: 'y' },
    ] as never,
  });
  const view = build(state);
  assert.equal(view.flagsByAgent.get('a1')?.length, 2);
  assert.equal(view.flagsByAgent.get('a2'), undefined);
});

test('proposals are keyed by their escalation', () => {
  const view = build(
    stateWith({
      proposals: [{ id: 'p1', escalationId: 'e1' }, { id: 'p2' }] as never,
    }),
  );
  assert.equal(view.proposalFor.get('e1')?.id, 'p1');
  assert.equal(view.proposalFor.get('e2'), undefined);
});

test('only open escalations and live overlaps count toward the nudges', () => {
  const view = build(
    stateWith({
      escalations: [
        { id: 'e1', status: 'open', context: {} },
        { id: 'e2', status: 'answered', context: {} },
      ] as never,
      overlaps: [{ live: true }, { live: false }] as never,
    }),
  );
  assert.equal(view.openEscalations.length, 1);
  assert.equal(view.liveOverlapCount, 1);
});

test('an open question joins to the agent that asked it', () => {
  const view = build(
    stateWith({
      agents: [AGENT({ id: 'a1', status: 'running' }), AGENT({ id: 'a2', status: 'waiting' })],
      escalations: [
        { id: 'e1', status: 'open', agentId: 'a1', context: {}, createdAt: '2026-01-01T00:00:00.000Z' },
        { id: 'e2', status: 'answered', agentId: 'a2', context: {}, createdAt: '2026-01-01T00:00:00.000Z' },
        { id: 'e3', status: 'open', agentId: null, context: {}, createdAt: '2026-01-01T00:00:00.000Z' },
      ] as never,
    }),
  );
  assert.equal(view.escalationByAgent.get('a1')?.id, 'e1', 'a resumed agent still owes its answer');
  assert.equal(view.escalationByAgent.get('a2'), undefined, 'an answered question clears the bot too');
  assert.equal(view.escalationByAgent.size, 1, 'an escalation nobody raised belongs to no bot');
  assert.deepEqual(
    view.openEscalations.map((e) => e.id),
    ['e1', 'e3'],
  );
});

test('streamed output lives in the feed, and only an output frame wakes its readers', () => {
  const feed = new LiveFeed();
  let woken = 0;
  const unsubscribe = feed.subscribe(() => (woken += 1));
  assert.equal(feed.apply({ type: 'agent:output', agentId: 'a1', delta: 'on' }), true);
  assert.equal(feed.apply({ type: 'agent:output', agentId: 'a1', delta: 'e' }), true);
  assert.equal(feed.apply({ type: 'dirty' }), false, 'a frame for the snapshot is not the feed’s');
  assert.equal(woken, 2);
  assert.equal(feed.output('a1'), 'one');
  assert.equal(feed.output('a2'), undefined);
  assert.equal(feed.output(null), undefined, 'no drawer open reads nothing');
  unsubscribe();
  feed.apply({ type: 'agent:output', agentId: 'a2', delta: 'three' });
  assert.equal(woken, 2);
  const state = stateWith({ agents: [AGENT({ id: 'a1' }), AGENT({ id: 'a2' })] });
  assert.equal(build(state, { selected: 'a1' }).selectedAgent?.id, 'a1');
});

test('a state response older than one already drawn for the same sections is dropped', () => {
  const order = new RefreshOrder();
  const older = order.begin();
  const newer = order.begin();
  assert.equal(order.accept(newer, null), 'draw');
  assert.equal(order.accept(older, new Set(['fleet', 'goals'])), 'drop', 'a newer whole answer covers it');

  const a = order.begin();
  const b = order.begin();
  assert.equal(order.accept(b, new Set(['fleet'])), 'draw');
  assert.equal(order.accept(a, new Set(['fleet'])), 'drop');
  const c = order.begin();
  const d = order.begin();
  assert.equal(order.accept(d, new Set(['fleet'])), 'draw');
  assert.equal(order.accept(c, new Set(['fleet', 'goals'])), 'draw', 'goals has nothing newer, so it is drawn');
});

test('an older whole answer is never drawn over a newer sectional one: the whole state is asked for again', () => {
  const order = new RefreshOrder();
  const whole = order.begin();
  const fleet = order.begin();
  assert.equal(order.accept(fleet, new Set(['fleet'])), 'draw');
  assert.equal(order.accept(whole, null), 'refetch-whole', 'drawn whole, it would regress fleet');

  const again = order.begin();
  assert.equal(order.accept(again, null), 'draw', 'the re-request is newer than every section, so it lands');
  assert.equal(order.accept(fleet, new Set(['fleet'])), 'drop', 'and the sectional answer it covers is now stale');
});

test('a whole answer newer than every sectional one is drawn, and an older whole one is dropped', () => {
  const order = new RefreshOrder();
  const fleet = order.begin();
  const older = order.begin();
  const newer = order.begin();
  assert.equal(order.accept(fleet, new Set(['fleet'])), 'draw');
  assert.equal(order.accept(newer, null), 'draw');
  assert.equal(order.accept(older, null), 'drop', 'a newer whole answer already landed: nothing to ask again');
});

test('taskFor tolerates an agent whose task is gone', () => {
  const state = stateWith({
    agents: [AGENT({ id: 'a1', taskId: 't1' }), AGENT({ id: 'a2', taskId: 'gone' })],
    tasks: [{ id: 't1' }] as never,
  });
  const view = build(state);
  assert.equal(view.taskFor(view.state.agents[0]!)?.id, 't1');
  assert.equal(view.taskFor(view.state.agents[1]!), null);
});

test('a claimed check becomes a keyboard entry, and never a live agent', () => {
  const state = stateWith({
    agents: [AGENT({ id: 'a1' })],
    validationChecks: [
      {
        originRef: 'issue:12',
        id: 'csv-opens',
        letter: 'B',
        title: 'The export opens',
        claimedBy: 'desktop (studio)',
        claimedAt: '2026-01-01T00:00:00.000Z',
      },
      { originRef: 'issue:12', id: 'pdf-prints', letter: 'C', title: 'The PDF prints', claimedBy: null },
    ] as never,
  });
  const view = build(state);
  assert.deepEqual(
    view.deskRuns.map((d) => [d.originRef, d.checkId, d.letter, d.label]),
    [['issue:12', 'csv-opens', 'B', 'desktop (studio)']],
    'one entry per live claim, and nothing for a check nobody holds',
  );
  assert.deepEqual(
    view.live.map((a) => a.id),
    ['a1'],
    'the fleet is the dispatched agents alone — this is what the cap counts',
  );
});

test('up next drops the rows the fleet is already out on', () => {
  const state = stateWith({
    agents: [AGENT({ id: 'a1', taskId: 't1' }), AGENT({ id: 'a2', taskId: 't2', status: 'done' })],
    tasks: [
      { id: 't1', originRef: 'issue:36273' },
      { id: 't2', originRef: 'issue:36279' },
    ] as never,
    readying: [{ id: 'r1', originRef: 'issue:36274', step: 'worktree' }] as never,
    upcoming: {
      cycleId: 'c1',
      at: '2026-01-01T00:00:00.000Z',
      items: [
        { origin: 'issue:36273', rule: 'issue-appraisal', status: 'dispatching' },
        { origin: 'issue:36274', rule: 'issue-appraisal', status: 'dispatching' },
        { origin: 'issue:36275', rule: 'issue-appraisal', status: 'dispatching' },
        { origin: 'issue:36279', rule: 'issue-appraisal', status: 'waiting' },
      ],
    },
  } as never);
  const view = build(state);
  assert.deepEqual(
    view.upNext.map((i) => i.origin),
    ['issue:36275', 'issue:36279'],
    'a live agent and a readying action each staff their origin; an ended agent staffs nothing',
  );
  assert.equal(view.state.upcoming?.items.length, 4, 'the snapshot itself is untouched');
});

test('up next is the whole queue when nothing is staffed', () => {
  const state = stateWith({
    upcoming: {
      cycleId: 'c1',
      at: '2026-01-01T00:00:00.000Z',
      items: [{ origin: 'issue:1', rule: 'issue-appraisal', status: 'waiting' }],
    },
  } as never);
  assert.deepEqual(
    build(state).upNext.map((i) => i.origin),
    ['issue:1'],
  );
});

test('a requeued job stands in for its origin, so the goal it redoes still reads as staffed', () => {
  const state = stateWith({
    agents: [AGENT({ id: 'a1', taskId: 't1', endedAt: null })],
    tasks: [{ id: 't1', originRef: 'job:job_F9Iy9o2rZQ' }] as never,
    jobs: [{ id: 'job_F9Iy9o2rZQ', originRef: 'issue:36275:part:solr', status: 'dispatched' }] as never,
  } as never);
  assert.equal(build(state).agentOnGoal.get('issue:36275')?.id, 'a1');
});

test('a job that stands in for nothing staffs no goal', () => {
  const state = stateWith({
    agents: [AGENT({ id: 'a1', taskId: 't1', endedAt: null })],
    tasks: [{ id: 't1', originRef: 'job:job_plain' }] as never,
    jobs: [{ id: 'job_plain', originRef: null, status: 'dispatched' }] as never,
  } as never);
  assert.equal(build(state).agentOnGoal.size, 0);
});
