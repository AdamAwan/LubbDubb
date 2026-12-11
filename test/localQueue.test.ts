import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store/store.js';
import { LocalQueueDesk } from '../src/localQueue/desk.js';
import { DEFAULT_LOCAL_QUEUE, type LocalQueuePolicy } from '../src/localQueue/policy.js';
import type { Prepared } from '../src/localQueue/prepare.js';
import { ENVIRONMENT_GOAL } from '../src/supervisor/environment.js';
import { localQueueRun } from '../src/dispatcher/rules/localQueueRun.js';
import type { StageContext } from '../src/dispatcher/rules/context.js';
import type { LocalQueueEntry } from '../src/types.js';

// → docs/spec/37-the-local-queue.md

interface Told {
  goal: number;
  summary: string;
  payload?: Record<string, unknown>;
}

interface Harness {
  store: Store;
  desk: LocalQueueDesk;
  told: Told[];
  prepared: string[];
  clock: { at: number };
  policy: LocalQueuePolicy;
  answers: { value: boolean };
}

function build(over: { prepare?: (ref: string) => Prepared; policy?: Partial<LocalQueuePolicy> } = {}): Harness {
  const store = new Store(':memory:');
  const told: Told[] = [];
  const prepared: string[] = [];
  const clock = { at: Date.now() };
  const answers = { value: true };
  const policy: LocalQueuePolicy = { ...DEFAULT_LOCAL_QUEUE, on: true, ...over.policy };
  const desk = new LocalQueueDesk({
    store,
    integrationBranch: 'main',
    policy: () => policy,
    prepare: (ref) => {
      prepared.push(ref);
      return Promise.resolve(
        over.prepare?.(ref) ?? {
          ok: true,
          commit: 'c0ffee1234567',
          head: 'abc1234567890',
          integration: 'def4567890123',
        },
      );
    },
    probe: () => Promise.resolve(answers.value),
    look: { start: () => Promise.resolve({ ok: true }), stop: () => Promise.resolve(), live: () => true },
    killAgent: () => true,
    events: {
      enqueue: (input) => {
        told.push(input);
        return true;
      },
    },
    feed: { append: () => null },
    cycle: () => undefined,
    errors: { record: () => undefined } as never,
    now: () => clock.at,
  });
  return { store, desk, told, prepared, clock, policy, answers };
}

function ask(h: Harness, goal: number, askedBy: 'supervisor' | 'operator' | 'harness' = 'supervisor'): LocalQueueEntry {
  return h.desk.request({ goal, kind: 'test', items: [], ref: `feat/${goal}`, askedBy, why: `test #${goal}` }).entry;
}

test('one entry runs at a time, the head first', async () => {
  const h = build();
  ask(h, 1);
  ask(h, 2);
  await h.desk.run();
  await h.desk.run();
  assert.equal(h.store.localQueue.running()?.goal, 1);
  assert.deepEqual(
    h.store.localQueue.queued().map((e) => e.goal),
    [2],
  );
  assert.deepEqual(h.prepared, ['feat/1']);
});

test('a second ask for a goal updates its entry and keeps its place', () => {
  const h = build();
  const first = ask(h, 1);
  ask(h, 2);
  const again = h.desk.request({
    goal: 1,
    kind: 'test',
    items: ['a'],
    ref: 'feat/1',
    askedBy: 'supervisor',
    why: 'again',
  });
  assert.equal(again.created, false);
  assert.equal(again.entry.id, first.id);
  assert.equal(h.store.localQueue.queued()[0]?.goal, 1);
});

test('a second ask while the entry runs keeps the items its worker was given', async () => {
  const h = build();
  const first = h.desk.request({
    goal: 1,
    kind: 'test',
    items: ['a'],
    ref: 'feat/1',
    askedBy: 'supervisor',
    why: 'first',
  });
  await h.desk.run();
  assert.equal(h.store.localQueue.running()?.id, first.entry.id);
  const again = h.desk.request({
    goal: 1,
    kind: 'test',
    items: ['b'],
    ref: 'feat/1',
    askedBy: 'supervisor',
    why: 'again',
  });
  assert.equal(again.created, false);
  assert.deepEqual(again.entry.items, ['a']);
  assert.equal(again.entry.why, 'again');
});

test('the run is on the merge commit, and starts with the environment found free, then a Check out step', async () => {
  const h = build();
  ask(h, 1);
  await h.desk.run();
  const running = h.store.localQueue.running();
  assert.equal(running?.commit, 'c0ffee1234567');
  assert.equal(running?.head, 'abc1234567890');
  assert.deepEqual(
    running?.steps.map((s) => s.name),
    ['Environment free', 'Check out'],
  );
});

test('a merge conflict blocks the entry and tells the goal, and the next one starts', async () => {
  const h = build({
    prepare: (ref) =>
      ref === 'feat/1'
        ? { ok: false, conflict: true, error: 'feat/1 does not merge cleanly with main' }
        : { ok: true, commit: 'aaa', head: 'aaa', integration: 'bbb' },
  });
  const blocked = ask(h, 1);
  ask(h, 2);
  await h.desk.run();
  assert.equal(h.store.localQueue.get(blocked.id)?.status, 'blocked');
  assert.ok(h.told.some((t) => t.goal === 1 && /blocked/.test(t.summary)));
  await h.desk.run();
  assert.equal(h.store.localQueue.running()?.goal, 2);
});

test('the run limit kills the entry and tells the environment supervisor', async () => {
  const h = build();
  ask(h, 1);
  await h.desk.run();
  const running = h.store.localQueue.running()!;
  h.clock.at = Date.parse(running.startedAt!) + h.policy.runLimitMs + 1;
  await h.desk.checkLimits();
  const ended = h.store.localQueue.get(running.id)!;
  assert.equal(ended.status, 'killed');
  assert.equal(ended.limit, 'run');
  assert.ok(h.told.some((t) => t.goal === ENVIRONMENT_GOAL && t.payload?.what === 'killed'));
});

test('the start limit kills a run whose product never answers', async () => {
  const h = build({ policy: { url: 'http://localhost:3000' } });
  h.answers.value = false;
  ask(h, 1);
  await h.desk.run();
  const running = h.store.localQueue.running()!;
  h.clock.at = Date.parse(running.startedAt!) + h.policy.startLimitMs + 1;
  await h.desk.checkLimits();
  assert.equal(h.store.localQueue.get(running.id)?.limit, 'start');
});

test('the stall limit kills a run with no step for too long', async () => {
  const h = build();
  ask(h, 1);
  await h.desk.run();
  const running = h.store.localQueue.running()!;
  h.clock.at = Date.now() + h.policy.stallLimitMs + 1;
  await h.desk.checkLimits();
  assert.equal(h.store.localQueue.get(running.id)?.limit, 'stall');
});

test('twice killed on one commit, only the operator can put it back', async () => {
  const h = build();
  const entry = ask(h, 1);
  for (let i = 0; i < 2; i++) {
    await h.desk.run();
    const running = h.store.localQueue.running()!;
    h.clock.at = Date.parse(running.startedAt!) + h.policy.runLimitMs + 1;
    await h.desk.checkLimits();
    if (i === 0) assert.deepEqual(h.desk.requeue(entry.id, 'try again', false), { ok: true });
  }
  assert.equal(h.store.localQueue.get(entry.id)?.kills, 2);
  const refused = h.desk.requeue(entry.id, 'once more', false);
  assert.equal(refused.ok, false);
  assert.deepEqual(h.desk.requeue(entry.id, 'the operator says go', true), { ok: true });
});

test('a report settles the run and tells the goal', async () => {
  const h = build();
  ask(h, 1);
  await h.desk.run();
  const running = h.store.localQueue.running()!;
  const origin = `issue:1:local:${running.runId}`;
  assert.equal(h.desk.report('issue:9:local:nope', 'passed', 'x'), null);
  const settled = h.desk.report(origin, 'passed', 'all three items passed');
  assert.equal(settled?.status, 'passed');
  assert.ok(h.told.some((t) => t.goal === 1 && /passed/.test(t.summary)));
  assert.equal(h.store.localQueue.running(), null);
});

test('a paused queue starts nothing', async () => {
  const h = build();
  h.desk.setPaused(true);
  ask(h, 1);
  await h.desk.run();
  assert.equal(h.store.localQueue.running(), null);
  h.desk.setPaused(false);
  await h.desk.run();
  assert.equal(h.store.localQueue.running()?.goal, 1);
});

test('an off queue does nothing', async () => {
  const h = build({ policy: { on: false } });
  ask(h, 1);
  await h.desk.run();
  assert.equal(h.store.localQueue.running(), null);
});

test('the running entry is dispatched once, read-only at its commit', async () => {
  const h = build();
  ask(h, 1);
  await h.desk.run();
  const entry = h.store.localQueue.running()!;
  const candidates: StageContext['candidates'] = [];
  const stage = {
    localQueueRun: { entry, items: [], title: 'Goal one', prs: [], landings: [] },
    activeOrigins: new Set<string>(),
    candidates,
    validationRoot: '/tmp/validation',
  } as unknown as StageContext;
  localQueueRun(stage);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0]?.origin, `issue:1:local:${entry.runId}`);
  const action = candidates[0]?.action as unknown as { type: string; prompt: string };
  assert.equal(action.type, 'dispatch_code_agent');
  assert.match(action.prompt, /local_queue_report/);
  const busy = { ...stage, activeOrigins: new Set([`issue:1:local:${entry.runId}`]), candidates: [] } as StageContext;
  localQueueRun(busy);
  assert.equal(busy.candidates.length, 0);
});
