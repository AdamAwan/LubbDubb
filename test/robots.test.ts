import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { issueOriginFamilies, issueOriginRef } from '../src/issueOrigins.js';
import { answersFixOrigin, answersOrigin } from '../src/pr/prAnswers.js';
import { reviewOrigin, reviewTriageOrigin } from '../src/review/prReview.js';
import { prCommentsOrigin } from '../src/dispatcher/reviewThreads.js';
import { holdsSign, oldestAsk, robotJob, robotMood } from '../web/src/view/robots.js';
import { folded, goalLine, type LineGoal, type LineTrain } from '../web/src/view/goalLine.js';
import { buildViewModel, type CockpitView } from '../web/src/view/viewModel.js';
import { withAsks } from './support/asks.js';

(globalThis as { React?: typeof React }).React = React;

const { Worker } = await import('../web/src/console/goalLineRobot.js');
const { Asleep } = await import('../web/src/console/goalLineSnooze.js');
const { buildFixtureState } = await import('./support/cockpitFixtures.js');

// → docs/spec/needs-you.md#robots

const NOW = Date.parse('2026-06-01T12:00:00.000Z');
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();

test('an issue origin says the job only where its family does', () => {
  const ref = issueOriginRef as (family: string, n: number, id?: string) => string;
  const WITH_ID = new Set(['part', 'describe', 'describeCheck', 'localValidationFix', 'validate', 'validateFailure']);
  for (const family of ['localValidation', 'remoteValidation', 'run', 'localQueue', 'split']) WITH_ID.add(family);
  const jobs = Object.fromEntries(
    issueOriginFamilies.map((f) => [f, robotJob(WITH_ID.has(f) ? ref(f, 7, '1') : ref(f, 7))]),
  );
  const said = Object.fromEntries(Object.entries(jobs).filter(([, job]) => job !== null));
  assert.deepEqual(said, {
    root: 'build',
    plan: 'plan',
    part: 'build',
    localValidationFix: 'fix',
    appraisal: 'investigate',
    investigate: 'investigate',
    validateFailure: 'investigate',
    validate: 'test',
    localValidation: 'test',
    remoteValidation: 'test',
    localQueue: 'test',
  });
});

test('a review of a pull request is told from a fix on it, and a bare pull request origin claims neither', () => {
  assert.equal(robotJob(reviewOrigin(4)), 'review');
  for (const origin of ['pr:4:ci', 'pr:4:mergeable', prCommentsOrigin(4), answersFixOrigin(4)])
    assert.equal(robotJob(origin), 'fix', origin);
  for (const origin of ['pr:4', 'pr:4:ci-gate', reviewTriageOrigin(4), answersOrigin(4, 'abc'), 'job:x', null])
    assert.equal(robotJob(origin), null, String(origin));
  assert.equal(robotJob('issue:4:constructor'), null);
});

test('the mood turns at one hour and at four, on the oldest ask', () => {
  assert.equal(robotMood(null, NOW), null);
  assert.equal(robotMood(ago(0), NOW), 'tapping');
  assert.equal(robotMood(ago(59), NOW), 'tapping');
  assert.equal(robotMood(ago(60), NOW), 'checking');
  assert.equal(robotMood(ago(239), NOW), 'checking');
  assert.equal(robotMood(ago(240), NOW), 'tea');
  assert.equal(oldestAsk([{ raisedAt: ago(5) }, { raisedAt: ago(90) }, { raisedAt: '' }]), ago(90));
  assert.equal(oldestAsk([{ raisedAt: '' }]), null);
});

function view(mutate: (state: CockpitView['state']) => void): CockpitView {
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

function goalWith(ref: string, origins: Record<string, string>): LineGoal {
  const line = goalLine(
    view((state) => {
      state.tasks = state.tasks.map((t) => ({ ...t, originRef: origins[t.agentId ?? ''] ?? t.originRef }));
    }),
  );
  const goal = line.goals.find((g) => g.ref === ref);
  assert.ok(goal !== undefined);
  return goal;
}

test('an agent on a pull request’s concern is on that part’s train, with its job', () => {
  const goal = goalWith('issue:390', { 'agent-a1': 'pr:413:review', 'agent-a4': 'issue:390' });
  const part = goal.parts.find((p) => p.pr === 'pr:413');
  assert.deepEqual([part?.working, part?.jobs], [['agent-a1'], ['review']]);
  assert.deepEqual([goal.working, goal.jobs], [['agent-a4'], ['build']]);
  assert.deepEqual(folded(goal).jobs, ['build', 'review'], 'folded, each job stays beside its agent');
});

test('a requeued job wears the hat of the work it redoes', () => {
  const line = goalLine(
    view((state) => {
      state.jobs = [{ ...state.jobs[0]!, id: 'job-x', originRef: 'issue:399:investigate' }];
      state.tasks = state.tasks.map((t) => (t.agentId === 'agent-a5' ? { ...t, originRef: 'job:job-x' } : t));
    }),
  );
  assert.deepEqual(line.goals.find((g) => g.ref === 'issue:399')?.jobs, ['investigate']);
});

const TRAIN = { ...goalWith('issue:399', {}), label: 'A goal', working: ['a'], asks: [] } satisfies LineTrain;

function worker(train: Partial<LineTrain>, priority = false): string {
  return renderToStaticMarkup(
    React.createElement(Worker, { train: { ...TRAIN, ...train }, y: 0, priority, now: NOW, onAgent: () => {} }),
  );
}
const asked = (minutes: number): LineTrain['asks'] => {
  const ask = view(() => {}).needsYou[0];
  assert.ok(ask !== undefined);
  return [{ ...ask, raisedAt: ago(minutes) }];
};

test('a robot is dressed for its first agent’s job, and its title says it', () => {
  const looks = {
    plan: 'beret',
    build: 'hardhat',
    fix: 'hardhat',
    investigate: 'deerstalker',
    review: 'glasses',
    test: 'goggles',
  } as const;
  for (const [job, look] of Object.entries(looks))
    assert.match(worker({ jobs: [job as keyof typeof looks] }), new RegExp(`class="cn-gl-${look}"`));
  const plain = worker({ jobs: [null] });
  for (const look of Object.values(looks)) assert.ok(!plain.includes(`cn-gl-${look}`), 'no job said, nothing worn');
  assert.ok(
    worker({ jobs: ['build'] }).includes('cn-gl-toolbox') && worker({ jobs: ['review'] }).includes('cn-gl-magnifier'),
  );
  const two = worker({ working: ['a', 'b'], jobs: ['review', 'build'] });
  assert.match(two, /title="2 agents working on A goal, the first reviewing — open the first"/);
  assert.ok(!two.includes('cn-gl-hardhat'));
});

test('a waiting robot shows how long, in its picture and its title', () => {
  const feet = worker({ jobs: ['build'], asks: asked(10) });
  assert.ok(feet.includes('cn-gl-feet') && !feet.includes('cn-gl-watch'));
  assert.match(feet, /title="1 agent working on A goal, building, waiting 10m for your answer — open it"/);
  const watch = worker({ jobs: ['test'], asks: asked(70) });
  assert.ok(watch.includes('cn-gl-watch') && watch.includes('cn-gl-goggles') && !watch.includes('cn-gl-flask'));
  const tea = worker({ jobs: ['build'], asks: asked(300) });
  assert.ok(tea.includes('cn-gl-tea') && tea.includes('cn-gl-lids') && tea.includes('cn-gl-hardhat'));
  assert.match(tea, /waiting 5h for your answer/);
  const slow = [feet, watch, tea].every((html) => html.includes('cn-bot-pulse-slow'));
  assert.ok(slow && worker({}).includes('cn-bot-pulse-quick'), 'the heart slows while it waits');
});

test('a waiting robot holds up its first ask’s number, until it has waited long enough to sit down', () => {
  const held = (minutes: number, priority = false): boolean => {
    const asks = asked(minutes);
    const sign = worker({ asks }, priority).includes('cn-gl-sign');
    assert.equal(holdsSign(asks, NOW), sign, 'the stop puts the number where the stick is');
    return sign;
  };
  assert.deepEqual([held(10), held(70), held(300)], [true, true, false]);
  assert.ok(held(10, true), 'from its rocket too');
  assert.equal(holdsSign([], NOW), false);
  assert.ok(!worker({}).includes('cn-gl-sign'));
});

test('a priority robot rides its rocket, and its propeller goes on the hat its job gives it', () => {
  for (const job of ['build', 'investigate', 'review', 'test', null] as const) {
    const html = worker({ jobs: [job] }, true);
    assert.ok(html.includes('cn-gear-flame') && html.includes('cn-gl-hat-blade'), String(job));
    const hatted = job === 'build' || job === 'investigate';
    assert.equal(html.includes('cn-gl-hat-dome'), !hatted, `${String(job)}: a beanie only where there is no hat`);
  }
  assert.ok(!worker({ jobs: ['build'] }).includes('cn-gear-flame'));
});

test('a snoozed goal is a sleeping robot, clear of an agent still out', () => {
  const goal: LineGoal = {
    ...goalWith('issue:399', {}),
    snoozed: { until: null },
    snoozedAsks: [...asked(1), ...asked(2)],
  };
  const draw = (beside: boolean): string =>
    renderToStaticMarkup(React.createElement(Asleep, { goal, y: 0, left: 10, beside, onGoal: () => {} }));
  const html = draw(false);
  assert.match(html, /^<button[^>]*title="[^"]*snoozed, 2 asks set aside\. Open the goal to wake it\."/);
  assert.ok(html.includes('cn-gl-nightcap') && html.includes('<b>2</b>'));
  assert.ok(!html.includes('cn-gl-asleep-beside') && draw(true).includes('cn-gl-asleep-beside'));
});
