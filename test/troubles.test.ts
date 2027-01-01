import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { folded, foldedOwner, goalLine, type LineGoal, type LineTrain } from '../web/src/view/goalLine.js';
import { ciTogether, rainsOn, weatherNext, weatherOf } from '../web/src/view/troubles.js';
import { buildViewModel, type CockpitView } from '../web/src/view/viewModel.js';
import { withAsks } from './support/asks.js';
import { decode } from './support/html.js';

(globalThis as { React?: typeof React }).React = React;

const { Haunt, Sky } = await import('../web/src/console/goalLineTroubles.js');
const { Worker } = await import('../web/src/console/goalLineRobot.js');
const { buildFixtureState } = await import('./support/cockpitFixtures.js');

// → docs/spec/needs-you.md#trouble-on-the-line

type State = CockpitView['state'];
type Status = State['agents'][number]['status'];

const ago = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();

/** #382 with nothing but what the test sends to it: a story at Plan, with no ask and no agent. */
const QUIET = 'issue:382';

function line(mutate: (state: State) => void): LineGoal[] {
  const state = withAsks(buildFixtureState());
  state.asks = state.asks.filter((ask) => ask.goalRef !== QUIET);
  mutate(state);
  const view = buildViewModel({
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
  return goalLine(view).goals;
}

const find = (goals: LineGoal[], ref: string): LineGoal => {
  const goal = goals.find((g) => g.ref === ref);
  assert.ok(goal !== undefined, `${ref} is on the line`);
  return goal;
};

/** An agent that was out on `origin` and ended as `status`, or is still out where it is `running`. */
function sent(state: State, id: string, origin: string, status: Status, started: number): void {
  const [agent] = state.agents;
  const [task] = state.tasks;
  assert.ok(agent !== undefined && task !== undefined);
  const endedAt = status === 'running' ? null : ago(started - 10);
  state.agents = [...state.agents, { ...agent, id, taskId: `t-${id}`, status, startedAt: ago(started), endedAt }];
  state.tasks = [...state.tasks, { ...task, id: `t-${id}`, agentId: id, originRef: origin }];
}

const ghostAt = (mutate: (state: State) => void, ref = QUIET): LineGoal['ghost'] => find(line(mutate), ref).ghost;

test('an agent that died leaves a ghost where its work stopped, and the train waits', () => {
  for (const status of ['failed', 'crashed'] as const) {
    const goal = find(
      line((s) => sent(s, 'dead', `${QUIET}:plan`, status, 30)),
      QUIET,
    );
    assert.deepEqual([goal.ghost?.agent, goal.ghost?.job, goal.state], ['dead', 'plan', 'waiting'], status);
  }
  const built = find(
    line((s) => sent(s, 'dead', QUIET, 'failed', 30)),
    QUIET,
  );
  assert.deepEqual([built.ghost?.job, built.at], ['build', 2], 'a builder’s ghost is at Build, with no plan to say so');
});

test('no ghost for an agent that finished, was killed, was replaced, or is being replaced', () => {
  for (const status of ['done', 'killed', 'interrupted'] as const)
    assert.equal(
      ghostAt((s) => sent(s, 'a', `${QUIET}:plan`, status, 30)),
      null,
      status,
    );
  const then = (next: (s: State) => void): LineGoal['ghost'] =>
    ghostAt((s) => {
      sent(s, 'dead', `${QUIET}:plan`, 'failed', 30);
      next(s);
    });
  assert.equal(
    then((s) => sent(s, 'next', `${QUIET}:plan`, 'running', 5)),
    null,
    'an agent is on it',
  );
  assert.equal(
    then((s) => sent(s, 'next', `${QUIET}:plan`, 'done', 15)),
    null,
    'a later agent finished it',
  );
  assert.equal(
    then((s) => {
      const readying = { originRef: `${QUIET}:plan` } as State['readying'][number];
      s.readying = [readying];
    }),
    null,
    'one is being readied',
  );
  assert.notEqual(
    then((s) => sent(s, 'before', `${QUIET}:plan`, 'done', 90)),
    null,
    'an earlier success does not settle it',
  );
});

test('no ghost for work that is no longer to be done, or that says no job', () => {
  assert.equal(
    ghostAt((s) => sent(s, 'dead', `${QUIET}:validate:1`, 'failed', 30)),
    null,
    'a tester’s goal is not at Validate',
  );
  assert.equal(
    ghostAt((s) => sent(s, 'dead', `${QUIET}:retro`, 'failed', 30)),
    null,
  );
});

/** #390's part on #414, whose CI the fixture has failing, with no live agent and no ask. */
const partOf = (goal: LineGoal, pr: string): LineTrain => {
  const part = goal.parts.find((p) => p.pr === pr);
  assert.ok(part !== undefined);
  return part;
};

test('a fixer’s ghost leaves with the CI failure it was sent for', () => {
  const ghost = (passing: boolean): LineTrain['ghost'] =>
    partOf(
      find(
        line((s) => {
          s.asks = [];
          s.agents = s.agents.filter((a) => a.endedAt !== null);
          sent(s, 'dead', 'pr:414:ci', 'failed', 30);
          if (!passing) return;
          s.world.pullRequests = s.world.pullRequests.map((pr) =>
            pr.number === 414
              ? { ...pr, ciStatus: 'passing', ciVerdict: { ...pr.ciVerdict, dispatch: [], escalate: [] } }
              : pr,
          );
        }),
        'issue:390',
      ),
      'pr:414',
    ).ghost;
  assert.equal(ghost(false)?.job, 'fix');
  assert.equal(ghost(true), null);
});

test('an ask and a snooze stand in front of a ghost, and folding keeps one in sight', () => {
  const haunted = find(
    line((s) => sent(s, 'dead', `${QUIET}:plan`, 'failed', 30)),
    QUIET,
  );
  const owner = foldedOwner('feature:1', 'A feature', [haunted], new Map());
  assert.equal(owner?.ghost?.agent, 'dead');
  const [part] = find(
    line(() => {}),
    'issue:390',
  ).parts;
  assert.ok(part !== undefined);
  const calm = { ...haunted, ghost: null, parts: [{ ...part, asks: [], working: [], jobs: [], ghost: haunted.ghost }] };
  assert.equal(folded(calm).ghost?.agent, 'dead', 'a part’s ghost shows on the folded goal');
  const worked = folded({ ...haunted, parts: [{ ...part, asks: [], working: ['a'], jobs: ['build'], ghost: null }] });
  assert.deepEqual([worked.ghost, worked.state], [null, 'moving']);
  const snoozed = ghostAt((s) => {
    sent(s, 'dead', `${QUIET}:plan`, 'failed', 30);
    const pause = { originRef: QUIET, since: ago(5), until: null };
    s.world.issues = s.world.issues.map((i) => (i.number === 382 ? { ...i, snoozed: pause } : i));
  });
  assert.equal(snoozed, null);
});

test('the ghost says what died and when, and opens that agent', () => {
  const goal = find(
    line((s) => sent(s, 'dead', `${QUIET}:plan`, 'failed', 30)),
    QUIET,
  );
  const html = decode(
    renderToStaticMarkup(React.createElement(Haunt, { train: goal, y: 0, now: Date.now(), onAgent: () => undefined })),
  );
  assert.match(html, /The agent planning Let a customer cancel .* died 20m ago, and nobody has taken it up — open it/);
});

const WET = { ci: 'failing' as const, working: ['a'], asks: [] };

test('it rains on a robot whose CI fails, and not where an ask waits or nobody is out', () => {
  assert.equal(rainsOn(WET), true);
  assert.equal(rainsOn({ ...WET, ci: 'passing' }), false);
  assert.equal(rainsOn({ ...WET, working: [] }), false);
  assert.equal(rainsOn({ ...WET, asks: [{}] }), false);
  const busy = { ci: 'passing' as const, working: ['a'] };
  const idle = { ci: 'failing' as const, working: [] };
  assert.equal(ciTogether([busy, idle]), 'passing', 'only the trains with a robot out');
  assert.equal(ciTogether([{ ...busy, working: [] }, idle]), 'failing');
  const train: LineTrain = {
    ...partOf(
      find(
        line(() => {}),
        'issue:390',
      ),
      'pr:414',
    ),
    ...WET,
    jobs: ['fix'],
  };
  const sky = renderToStaticMarkup(React.createElement(Sky, { train, y: 0 }));
  assert.match(sky, /cn-gl-cloud/);
  const robot = renderToStaticMarkup(
    React.createElement(Worker, { train, y: 0, priority: false, now: Date.now(), onAgent: () => undefined }),
  );
  assert.match(robot, /cn-gl-umbrella/);
  assert.match(robot, /CI failing/);
});

test('the sun comes out only when failing CI then passes, a run in between or not', () => {
  const fine = weatherOf('passing');
  assert.equal(weatherNext(fine, 'passing'), fine);
  const failed = weatherNext(fine, 'failing');
  assert.deepEqual([failed.wet, failed.sun], [true, false]);
  assert.equal(weatherNext(failed, 'passing').sun, true);
  const running = weatherNext(failed, null);
  assert.equal(running.sun, false);
  assert.equal(weatherNext(running, 'passing').sun, true);
  assert.equal(weatherNext(weatherOf(null), 'passing').sun, false, 'nothing had failed in view');
});
