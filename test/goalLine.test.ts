import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildViewModel, type CockpitView } from '../web/src/view/viewModel.js';
import {
  allWorking,
  branchesOpen,
  foldedOwner,
  goalLine,
  hiddenParts,
  shownParts,
  type LineGoal,
} from '../web/src/view/goalLine.js';
import { builtOf } from '../web/src/view/lineNews.js';
import { buildAskQueue } from '../src/asks/queue.js';
import { withAsks } from './support/asks.js';

const { buildFixtureState } = await import('./support/cockpitFixtures.js');

type State = CockpitView['state'];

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

test('every standing ask is on a train or among the asks not on the line, once', () => {
  const v = view();
  const line = goalLine(v);
  const drawn = [
    ...line.goals.flatMap((goal) => [...goal.asks, ...goal.parts.flatMap((part) => part.asks)]),
    ...line.loose,
  ].map((ask) => ask.id);
  assert.ok(v.needsYou.length > 0);
  assert.deepEqual([...drawn].sort(), v.needsYou.map((ask) => ask.id).sort());
  assert.ok(line.loose.length > 0, 'the fixture world has asks about no goal');
  assert.ok(line.loose.every((ask) => !line.goals.some((goal) => goal.ref === ask.goalRef)));
});

test('an ask that names a part’s pull request stops that part, and any other stops the goal', () => {
  const plain = goalLine(view()).goals.find((goal) => goal.ref === 'issue:390');
  assert.ok(plain !== undefined && plain.parts.length >= 2, 'the fixture goal has a plan of several parts');
  assert.equal(plain.state, 'stopped', 'its merge ask names no pull request, so it is the goal’s own');

  const onPart = goalLine(
    view((state) => {
      state.asks = state.asks.map((ask) => (ask.id === 'esc-7' ? { ...ask, prNumber: 413 } : ask));
    }),
  ).goals.find((goal) => goal.ref === 'issue:390');
  const payment = onPart?.parts.find((part) => part.label === 'payment');
  assert.equal(payment?.state, 'stopped');
  assert.deepEqual(
    payment?.asks.map((ask) => ask.id),
    ['esc-7'],
  );
  assert.ok(!onPart?.asks.some((ask) => ask.id === 'esc-7'), 'and it is drawn once');
  assert.equal(onPart?.parts.find((part) => part.label === 'client')?.state, 'done');
});

test('a part with a pull request carries it as a ref, so its name links there', () => {
  const goal = goalLine(view()).goals.find((g) => g.ref === 'issue:390');
  assert.equal(goal?.pr, null, 'a goal’s own train names no pull request');
  assert.equal(goal?.parts.find((part) => part.label === 'payment')?.pr, 'pr:413');
});

test('a goal’s parts are open where it is stopped, until the operator says otherwise', () => {
  const goals = goalLine(
    view((state) => {
      state.asks = state.asks.filter((ask) => ask.goalRef !== 'issue:390');
    }),
  ).goals;
  const stopped = goals.find((goal) => goal.parts.length > 0 && goal.stopped);
  const clear = goals.find((goal) => goal.parts.length > 0 && !goal.stopped);
  assert.ok(stopped !== undefined && clear !== undefined, 'the fixture world has both');
  assert.equal(branchesOpen(stopped, new Map()), true);
  assert.equal(branchesOpen(clear, new Map()), false);
  assert.equal(branchesOpen(stopped, new Map([[stopped.ref, false]])), false);
  assert.equal(branchesOpen(clear, new Map([[clear.ref, true]])), true);
  const single = goals.find((goal) => goal.parts.length === 0);
  assert.ok(single !== undefined);
  assert.equal(branchesOpen(single, new Map([[single.ref, true]])), false, 'nothing to branch into');
});

test('an agent is on the train its work is: a part’s, through its origin or its pull request, else the goal’s', () => {
  const goal = goalLine(
    view((state) => {
      const retarget = (agentId: string, originRef: string): void => {
        state.tasks = state.tasks.map((t) => (t.agentId === agentId ? { ...t, originRef } : t));
      };
      retarget('agent-a4', 'issue:390:part:refunds');
      retarget('agent-a1', 'pr:414');
      retarget('agent-a2', 'issue:390');
    }),
  ).goals.find((g) => g.ref === 'issue:390');
  assert.ok(goal !== undefined);
  const refunds = goal.parts.find((part) => part.label === 'refunds');
  assert.ok(refunds !== undefined && refunds.working.includes('agent-a4'), 'the part’s own origin');
  const onPr = goal.parts.find((part) => part.working.includes('agent-a1'));
  assert.ok(onPr !== undefined, 'the part whose pull request the agent is on');
  assert.deepEqual(goal.working, ['agent-a2'], 'the goal’s own train carries only what no part does');
  assert.deepEqual([...allWorking(goal)].sort(), ['agent-a1', 'agent-a2', 'agent-a4']);
  assert.equal(goal.agents, 3);
});

test('a goal whose open pull requests a person wrote, with no agent out, is watched rather than moving', () => {
  const onBranch = (branch: string) =>
    goalLine(
      view((state) => {
        state.world.pullRequests = state.world.pullRequests.map((pr) => (pr.number === 426 ? { ...pr, branch } : pr));
        state.asks = state.asks.filter((ask) => ask.goalRef !== 'issue:396');
      }),
    ).goals.find((g) => g.ref === 'issue:396');
  assert.equal(onBranch('feature/admin-header-bar')?.state, 'watching', 'a person’s branch');
  assert.equal(onBranch('issue/396')?.state, 'moving', 'the fleet’s own branch');
});

function prioritise(state: State): void {
  state.asks = state.asks.map((ask) =>
    ask.id === 'esc-1' || ask.id === 'esc-7' ? { ...ask, priority: { reason: 'customers hit' } } : ask,
  );
}

/** Each run of equal keys appears once: the line never splits a module or a feature. */
function contiguous(keys: readonly string[]): boolean {
  const seen = new Set<string>();
  return keys.every((key, i) => {
    if (i > 0 && keys[i - 1] === key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const moduleOf = (goal: LineGoal): string => goal.module ?? '';
const featureOf = (goal: LineGoal): string => `${moduleOf(goal)}:${String(goal.feature?.number ?? 0)}`;

test('the line groups goals by module, then by feature, each drawn once', () => {
  const line = goalLine(view());
  const checkout = line.goals.find((goal) => goal.ref === 'issue:390');
  assert.deepEqual(checkout?.feature, { number: 350, title: 'Checkout and payments' });
  assert.equal(checkout?.module, 'payments', 'its feature is in the payments module');
  assert.ok(
    line.goals.some((goal) => goal.module === null),
    'the fixture world has goals in no module',
  );
  assert.ok(contiguous(line.goals.map(moduleOf)));
  assert.ok(contiguous(line.goals.map(featureOf)));
  assert.equal(line.goals.at(-1)?.module, null, 'goals in no module come after those in one');
  assert.equal(line.waiting.get('feature:350'), 1, 'the question waiting on the feature’s owner');
});

test('a goal with no feature placed in a module is drawn under that module, with or without a supervisor; unplaced stays in no module', () => {
  const lone = goalLine(view()).goals.find((goal) => goal.feature === null);
  assert.ok(lone !== undefined, 'the fixture world has a goal with no feature');
  const number = Number(lone.ref.replace('issue:', ''));
  const placed = (module: string | null) =>
    goalLine(
      view((state) => {
        state.supervisor.placedGoals = module === null ? [] : [{ goal: number, module }];
      }),
    ).goals;
  const goals = placed('payments');
  const goal = goals.find((g) => g.ref === lone.ref);
  assert.equal(goal?.module, 'payments');
  assert.equal(goal?.feature, null, 'drawn under No feature');
  assert.ok(contiguous(goals.map(moduleOf)));
  assert.ok(contiguous(goals.map(featureOf)));
  assert.equal(placed(null).find((g) => g.ref === lone.ref)?.module, null);
});

test('an urgent goal lifts its feature and its module above the rest, even from no module', () => {
  const plain = goalLine(view()).goals;
  const target = [...plain].reverse().find((goal) => goal.module === null && goal.asks.length > 0);
  assert.ok(target !== undefined, 'the fixture world has a stopped goal in no module');
  const goals = goalLine(
    view((state) => {
      state.asks = state.asks.map((ask) =>
        ask.goalRef === target.ref ? { ...ask, priority: { reason: 'customers hit' } } : ask,
      );
    }),
  ).goals;
  assert.equal(goals[0]?.ref, target.ref);
  assert.ok(contiguous(goals.map(moduleOf)));
  assert.ok(contiguous(goals.map(featureOf)));
});

test('goals holding an ask with a priority reason lead their feature and module', () => {
  const goals = goalLine(view(prioritise)).goals;
  const urgent = goals.filter((goal) => goal.urgent).map((goal) => goal.ref);
  assert.deepEqual([...urgent].sort(), ['issue:376', 'issue:390']);
  assert.deepEqual(
    goals.slice(0, 2).map((goal) => goal.ref),
    urgent,
  );
});

test('a goal the operator flagged a priority is marked on the line', () => {
  const flagged = goalLine(view()).goals;
  assert.deepEqual(
    flagged.filter((goal) => goal.priority).map((goal) => goal.ref),
    ['issue:390'],
  );

  const unflagged = goalLine(
    view((state) => {
      state.world.issues = state.world.issues.map((issue) => ({ ...issue, priority: null }));
    }),
  ).goals;
  assert.ok(unflagged.every((goal) => !goal.priority));
});

test('an urgent goal shows only its stopped parts until the operator opens it', () => {
  const goal = goalLine(
    view((state) => {
      prioritise(state);
      state.asks = state.asks.map((ask) => (ask.id === 'esc-7' ? { ...ask, prNumber: 413 } : ask));
    }),
  ).goals.find((g) => g.ref === 'issue:390');
  assert.ok(goal !== undefined && goal.parts.length > 1);
  assert.deepEqual(
    shownParts(goal, new Map()).map((part) => part.label),
    ['payment'],
  );
  assert.equal(shownParts(goal, new Map([[goal.ref, true]])).length, goal.parts.length);
  assert.equal(shownParts({ ...goal, urgent: false }, new Map()).length, goal.parts.length);
});

test('the parts an urgent goal hides are one train that keeps their agents', () => {
  const goal = goalLine(
    view((state) => {
      prioritise(state);
      state.asks = state.asks.map((ask) => (ask.id === 'esc-7' ? { ...ask, prNumber: 413 } : ask));
      state.tasks = state.tasks.map((t) =>
        t.agentId === 'agent-a4' ? { ...t, originRef: 'issue:390:part:refunds' } : t,
      );
    }),
  ).goals.find((g) => g.ref === 'issue:390');
  assert.ok(goal !== undefined);
  const shown = shownParts(goal, new Map());
  const more = hiddenParts(goal, shown);
  assert.ok(more !== null);
  assert.equal(more.label, `${String(goal.parts.length - 1)} more parts`);
  assert.ok(more.working.includes('agent-a4'));
  assert.equal(more.state, 'moving');
  assert.equal(
    [...goal.working, ...shown.flatMap((p) => p.working), ...more.working].length,
    allWorking(goal).length,
    'every agent is on exactly one train',
  );
  assert.equal(hiddenParts(goal, goal.parts), null);
  const merged = goal.parts.filter((p) => p.state === 'done');
  assert.equal(hiddenParts({ ...goal, parts: merged }, [])?.state, 'done');
});

test('a split goal says how many of its parts are merged, and nothing before its plan is approved', () => {
  const goal = goalLine(view()).goals.find((g) => g.ref === 'issue:390');
  assert.ok(goal !== undefined);
  assert.deepEqual(builtOf(goal), { merged: 1, of: goal.parts.length });
  assert.equal(builtOf({ ...goal, at: 1 }), null);
  assert.equal(builtOf({ ...goal, parts: [] }), null);
});

test('the queue puts asks with a priority reason first, as answer-now, in both orders', () => {
  const state = buildFixtureState();
  const plain = buildAskQueue(state);
  const asks = buildAskQueue(state, null, undefined, new Map([['esc-3', 'customers hit']]));
  const urgent = asks.find((ask) => ask.id === 'esc-3');
  assert.equal(asks[0]?.id, 'esc-3');
  assert.equal(urgent?.focusRank, 0);
  assert.equal(urgent?.urgency, 'now');
  assert.deepEqual(urgent?.priority, { reason: 'customers hit' });
  assert.deepEqual(
    asks.slice(1).map((ask) => ask.id),
    plain.filter((ask) => ask.id !== 'esc-3').map((ask) => ask.id),
  );
});

test('a goal carries what holds it besides its asks, and its spend', () => {
  const v = view((s) => {
    const issue = s.world.issues.find((i) => i.number === 390);
    assert.ok(issue);
    issue.spend = { ...issue.spend, costUsd: 12.5 } as NonNullable<typeof issue.spend>;
  });
  const goals = goalLine(v).goals;
  const g390 = goals.find((g) => g.ref === 'issue:390');
  assert.ok(g390);
  assert.ok(g390.held.some((h) => h.startsWith('part “cutover”: ')));
  const asks = new Set(v.needsYou.map((a) => a.summary ?? a.title));
  assert.ok(
    g390.held.every((h) => !asks.has(h)),
    'an ask is a signal on the line, never said again as held',
  );
  assert.equal(g390.spend, 12.5);
  const g368 = goals.find((g) => g.ref === 'issue:368');
  assert.equal(g368?.held.filter((h) => h.startsWith('stack can’t land')).length, 1);
});

test('an open story under a feature that nothing is moving is on the line, idle, with why', () => {
  const goals = goalLine(view()).goals;
  const idle = goals.find((g) => g.ref === 'issue:332');
  assert.ok(idle, 'a blocked story under its feature is drawn');
  assert.equal(idle.idle, true);
  assert.equal(idle.state, 'waiting');
  assert.deepEqual(idle.feature?.number, 300);
  assert.ok(idle.held.includes('no agent capacity'));
  assert.equal(
    goals.find((g) => g.ref === 'issue:341'),
    undefined,
    'a story under no feature that nothing is moving stays off',
  );
});

test('a goal still being appraised stands at Intake, not Build', () => {
  const v = view((s) => {
    const issue = s.world.issues.find((i) => i.number === 332);
    assert.ok(issue);
    issue.pickup = { eligible: false, status: 'appraisal', reasons: ['a goal appraisal is running'] };
  });
  const goal = goalLine(v).goals.find((g) => g.ref === 'issue:332');
  assert.equal(goal?.at, 0);
  assert.ok(goal?.held.includes('a goal appraisal is running'));
});

test('a goal whose planner or appraiser is out stands at Plan or Intake, not Build', () => {
  const at = (origin: string, status: 'planning' | 'eligible') =>
    goalLine(
      view((s) => {
        const issue = s.world.issues.find((i) => i.number === 332);
        assert.ok(issue);
        issue.pickup = { eligible: false, status, reasons: ['planning agent running'] };
        s.plans = (s.plans ?? []).filter((p) => p.originRef !== 'issue:332');
        s.world.pullRequests = s.world.pullRequests.filter((pr) => !pr.branch.startsWith('issue/332'));
        s.tasks = s.tasks.map((t) => (t.agentId === 'agent-a2' ? { ...t, originRef: origin } : t));
      }),
    ).goals.find((g) => g.ref === 'issue:332')?.at;
  assert.equal(at('issue:332:plan', 'planning'), 1, 'the planner');
  assert.equal(at('issue:332:appraisal', 'eligible'), 0, 'the appraiser');
  assert.equal(at('issue:332', 'eligible'), 2, 'an agent on the goal itself is building');
});

test('a folded owner carries every ask and agent under it as one train, at the first busy station', () => {
  const goals = goalLine(view()).goals;
  const order = new Map(
    goals.flatMap((g) => g.asks.concat(g.parts.flatMap((p) => p.asks))).map((a, i) => [a.id, i + 1]),
  );
  const asks = goals.flatMap((g) => g.asks.length + g.parts.reduce((n, p) => n + p.asks.length, 0));
  const train = foldedOwner('module:', 'Everything', goals, order);
  assert.ok(train !== null);
  assert.equal(
    train.asks.length,
    asks.reduce((a, b) => a + b, 0),
    'no ask goes out of sight in a fold',
  );
  assert.deepEqual(
    train.asks.map((a) => order.get(a.id)),
    [...train.asks.map((a) => order.get(a.id))].sort((a, b) => (a ?? 0) - (b ?? 0)),
    'in queue order',
  );
  assert.equal(
    train.working.length,
    goals.reduce((n, g) => n + allWorking(g).length, 0),
    'nor an agent',
  );
  const busy = goals.filter((g) => g.stopped || allWorking(g).length > 0).map((g) => g.at);
  assert.equal(train.at, Math.min(...busy));
  assert.equal(train.state, 'stopped');
  assert.equal(foldedOwner('module:', 'Nothing', [], order), null);
});

test('a folded owner leaves a snoozed goal out of its train, as the open line does', () => {
  const goals = goalLine(view()).goals;
  const live = goals.find((g) => g.asks.length > 0);
  assert.ok(live !== undefined, 'the fixture holds a goal stopped on an ask');
  const snoozed = { ...live, snoozed: { until: null }, state: 'snoozed' as const };
  assert.equal(foldedOwner('feature::1', 'Only snoozed', [snoozed], new Map()), null);
  const other = goals.find((g) => g !== live && g.asks.length === 0 && allWorking(g).length === 0);
  if (other !== undefined) {
    const train = foldedOwner('feature::1', 'Mixed', [snoozed, other], new Map());
    assert.equal(train?.asks.length, 0, 'the snoozed goal’s ask is not a stop');
  }
});

test('a part with an open pull request carries its gates; one without, and the goal’s own train, none', () => {
  const goal = goalLine(view()).goals.find((g) => g.ref === 'issue:390');
  assert.ok(goal);
  assert.equal(goal.gates, null);
  const open = goal.parts.filter((p) => p.pr !== null && p.state !== 'done');
  assert.ok(open.length > 0);
  for (const part of open) assert.notEqual(part.gates, null, part.label);
  for (const part of goal.parts.filter((p) => p.pr === null)) assert.equal(part.gates, null, part.label);
});
