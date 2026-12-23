import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, loadSupervisedConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { dispatchVerdict, DEFAULT_COOLDOWN } from '../src/dispatcher/dispatchCooldown.js';
import { askedAlready } from '../src/dispatcher/admission.js';
import { mayOutliveProblem, settledPrAsks } from '../src/escalation/settledPrAsks.js';
import { adviceTaken } from '../src/insights/advice.js';
import { cardNews } from '../src/supervisor/cardNews.js';
import { RECHECK_NOTE } from '../src/supervisor/stranded.js';
import type { CiCheck, Decision, Escalation, Issue, PullRequest, WorldSnapshot } from '../src/types.js';

// → docs/spec/pull-requests.md#an-ask-about-a-problem-that-has-gone, docs/spec/reaching-the-operator.md#taking-a-card-down

const GOAL = 7;
const PR = 12;

const EXPIRED: CiCheck = {
  name: 'build',
  status: 'pending',
  blocking: true,
  expired: true,
  requeueRef: 'eval-1',
};
const check = (status: CiCheck['status'], name = 'build'): CiCheck => ({ name, status, blocking: true });

function pull(over: Partial<PullRequest> = {}): PullRequest {
  return {
    id: `pr-${PR}`,
    number: PR,
    title: 'Add the export',
    branch: `issue/${GOAL}`,
    ciStatus: 'passing',
    ciChecks: [check('passing')],
    unresolvedComments: [],
    approved: false,
    mergeable: true,
    mergeableState: 'clean',
    merged: false,
    ...over,
  };
}

function issue(): Issue {
  return {
    id: `issue-${GOAL}`,
    number: GOAL,
    title: 'Export the report',
    body: '',
    state: 'open',
    labels: [],
    linkedPrNumber: PR,
  };
}

function ask(origin: string, over: Partial<Escalation> = {}): Escalation {
  return {
    id: 'esc_1',
    type: 'resolve_ambiguity',
    status: 'open',
    prompt: 'stuck',
    context: { originRef: origin, prNumber: PR, ciChecks: ['build'] },
    agentId: null,
    taskId: null,
    response: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    answeredAt: null,
    ...over,
  };
}

const settles = (esc: Escalation, openPrs: PullRequest[], ended: [number, 'merged' | 'closed'][] = []): boolean =>
  settledPrAsks({ openEscalations: [esc], openPrs, settledPrs: () => new Map(ended) }).length === 1;

test('an ask is settled when its pull request ends, and never while the pull request is only missing', () => {
  for (const concern of ['ci', 'ci-gate', 'mergeable', 'comments'])
    assert.equal(settles(ask(`pr:${PR}:${concern}`), [], [[PR, 'merged']]), true, concern);
  assert.equal(settles(ask(`pr:${PR}:ci`), []), false, 'absent from the reading is not merged');
  const red = pull({ ciStatus: 'failing', ciChecks: [check('failing')] });
  assert.equal(settles(ask(`pr:${PR}:ci`), [red], [[PR, 'closed']]), false, 'a reopened pull request is open');
});

test('a CI ask is settled by the check it names passing, not by a run in flight', () => {
  const ci = ask(`pr:${PR}:ci`);
  assert.equal(settles(ci, [pull()]), true);
  assert.equal(settles(ci, [pull({ ciStatus: 'pending', ciChecks: [check('pending')] })]), false);
  assert.equal(settles(ci, [pull({ ciStatus: 'pending', ciChecks: [] })]), false, 'a push drops checks before a run');
  assert.equal(
    settles(ci, [pull({ ciStatus: 'pending', ciChecks: [check('passing'), check('pending', 'sign-off')] })]),
    true,
    'an unrelated check still waiting does not keep it',
  );
  assert.equal(
    settles(ci, [pull({ ciStatus: 'failing', ciChecks: [check('passing'), check('failing', 'lint')] })]),
    false,
    'CI is still red',
  );
  const unnamed = ask(`pr:${PR}:ci`, { context: { originRef: `pr:${PR}:ci` } });
  assert.equal(settles(unnamed, [pull()]), true, 'an ask from before the names were kept reads CI as a whole');
});

test('a gate ask is settled once its check has finished, and a conflict ask once the branch is clean', () => {
  const gate = ask(`pr:${PR}:ci-gate`);
  assert.equal(settles(gate, [pull({ ciStatus: 'pending', ciChecks: [EXPIRED] })]), false);
  assert.equal(settles(gate, [pull({ ciStatus: 'failing', ciChecks: [check('failing')] })]), true);
  const conflict = ask(`pr:${PR}:mergeable`);
  assert.equal(settles(conflict, [pull()]), true);
  assert.equal(settles(conflict, [pull({ mergeableState: 'dirty' })]), false);
  assert.equal(settles(conflict, [pull({ mergeableState: 'unknown' })]), false);
  assert.equal(settles(conflict, [pull({ mergeableState: 'blocked', mergeable: false })]), false, 'a draft hides it');
  const twins = pull({ ciStatus: 'pending', ciChecks: [check('passing'), EXPIRED] });
  assert.equal(settles(gate, [twins]), false, 'two checks of one name are both read');
  assert.equal(mayOutliveProblem(ask(`pr:${PR}:review`)), true);
  assert.equal(mayOutliveProblem(conflict), false);
});

test('a review ask is settled once every thread is handled', () => {
  const thread = { id: 'c1', author: 'reviewer', body: 'Rename this', handled: false };
  const withThread = (handled: boolean): PullRequest =>
    pull({ unresolvedComments: [{ ...thread, handled }] as PullRequest['unresolvedComments'] });
  assert.equal(settles(ask(`pr:${PR}:comments`), [withThread(false)]), false);
  assert.equal(settles(ask(`pr:${PR}:comments`), [withThread(true)]), true);
});

test('a worker’s, a supervisor’s and an approval ask are never settled by it', () => {
  const origin = `pr:${PR}:ci`;
  assert.equal(settles(ask(origin, { agentId: 'agent_1' }), [pull()]), false);
  assert.equal(settles(ask(origin, { type: 'approve_change' }), [pull()]), false);
  const marked = ask(origin, { context: { originRef: origin, supervisor: { goal: GOAL, kind: 'card' } } });
  assert.equal(settles(marked, [pull()]), false);
});

test('settling an ask gives its origin a fresh budget, so the same problem coming back is worked and asked again', () => {
  const origin = `pr:${PR}:ci-gate`;
  const at = (minute: number, action: Decision['action']): Decision => ({
    id: `d${minute}`,
    cycleId: 'c',
    action,
    outcome: 'executed',
    detail: '',
    rule: null,
    admission: null,
    createdAt: new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString(),
  });
  const requeue = { type: 'requeue_ci_check' as const, reason: 'expired', originRef: origin };
  const spent = [
    at(4, { type: 'escalate_to_human', reason: 'cap', context: { originRef: origin } }),
    at(3, requeue),
    at(2, requeue),
    at(1, requeue),
  ];
  const now = '2026-12-01T12:00:00.000Z';
  assert.equal(dispatchVerdict(origin, now, spent, DEFAULT_COOLDOWN).kind, 'hold');
  assert.equal(askedAlready(origin, [], spent), true);

  const settled = [at(5, { type: 'no_op', reason: 'gone', settlesOrigin: origin }), ...spent];
  assert.equal(dispatchVerdict(origin, now, settled, DEFAULT_COOLDOWN).kind, 'dispatch');
  assert.equal(askedAlready(origin, [], settled), false);
  assert.equal(askedAlready('pr:99:ci', [], settled), false);
});

interface Rig {
  system: System;
  world: WorldSnapshot;
  requeued: string[];
}

function rig(pullRequests: PullRequest[], brain?: ScriptedBrain): Rig {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-stale-asks-'));
  const load = brain === undefined ? loadConfig : loadSupervisedConfig;
  const system = buildSystem(
    load({
      selfUpdate: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    {
      worktrees: new FakeWorktreeManager(dir),
      errorMirror: () => {},
      ...(brain === undefined ? {} : { supervisorBrain: brain }),
    },
  );
  const world: WorldSnapshot = { takenAt: '2026-12-01T10:00:00.000Z', pullRequests, issues: [issue()] };
  system.connector.getState = async () => structuredClone(world);
  const requeued: string[] = [];
  system.sink.requeueCiCheck = async (input) => {
    requeued.push(input.requeueRef);
    return { ok: true };
  };
  return { system, world, requeued };
}

function raise(system: System, concern: string): Escalation {
  return system.escalations.create({
    type: 'resolve_ambiguity',
    prompt: `PR #${PR} is stuck`,
    context: { originRef: `pr:${PR}:${concern}`, prNumber: PR, ciChecks: ['build'] },
  });
}

test('the pulse takes down a CI ask once CI passes, records why, and tells the goal’s supervisor', async () => {
  const brain = new ScriptedBrain(async (_input, call) => {
    await call('hold', { reason: 'waiting' });
  });
  const { system, world } = rig([pull({ ciStatus: 'failing', ciChecks: [check('failing')] })], brain);
  await system.harness.runCycle('manual');
  await system.supervisor.desk.settled();
  const esc = raise(system, 'ci');
  await system.harness.runCycle('manual');
  assert.equal(system.store.escalations.getEscalation(esc.id)?.status, 'open', 'CI is still failing');

  world.staleSources = ['github'];
  world.pullRequests = [pull()];
  await system.harness.runCycle('manual');
  assert.equal(system.store.escalations.getEscalation(esc.id)?.status, 'open', 'a partial read settles nothing');

  delete world.staleSources;
  await system.harness.runCycle('manual');
  await system.supervisor.desk.settled();
  assert.equal(system.store.escalations.getEscalation(esc.id)?.status, 'dismissed');
  const row = system.store.decisions.listDecisions().find((d) => d.action.settlesOrigin === `pr:${PR}:ci`);
  assert.match(row?.detail ?? '', /CI on PR #12 is no longer failing/);
  const told = brain.turns.map((t) => t.message).join('\n');
  assert.match(told, /\[world\] the harness took down an ask nobody has to answer now: "PR #12 is stuck"/);
  assert.doesNotMatch(told, /\[operator_answered\]/, 'nobody answered it');
  system.store.close();
});

test('an ask the operator dismissed still gives its origin a fresh budget once the problem goes', async () => {
  const red = pull({ ciStatus: 'failing', ciChecks: [check('failing')] });
  const { system, world } = rig([red]);
  const origin = `pr:${PR}:ci`;
  const attempt = { type: 'dispatch_code_agent' as const, reason: 'fix', originRef: origin };
  const put = (action: Decision['action']): void =>
    void system.store.decisions.recordDecision({ cycleId: 'earlier', action, outcome: 'executed', detail: '' });
  for (let i = 0; i < 3; i += 1) put(attempt);
  put({ type: 'escalate_to_human', reason: 'cap', context: { originRef: origin, ciChecks: ['build'] } });
  const verdict = (): string =>
    dispatchVerdict(origin, new Date().toISOString(), system.store.decisions.listDecisions(200), DEFAULT_COOLDOWN).kind;
  await system.harness.runCycle('manual');
  assert.equal(verdict(), 'hold', 'still red: the attempts stay spent');

  await new Promise((resolve) => setTimeout(resolve, 5));
  world.pullRequests = [pull()];
  await system.harness.runCycle('manual');
  await system.harness.runCycle('manual');
  assert.equal(verdict(), 'dispatch');
  const rows = system.store.decisions.listDecisions(200).filter((d) => d.action.settlesOrigin === origin);
  assert.equal(rows.length, 1, 'said once');
  system.store.close();
});

test('the operator’s own answer to a pull request ask reaches the goal’s supervisor', async () => {
  const brain = new ScriptedBrain(async (_input, call) => {
    await call('hold', { reason: 'waiting' });
  });
  const { system } = rig([pull({ ciStatus: 'failing', ciChecks: [check('failing')] })], brain);
  await system.harness.runCycle('manual');
  await system.supervisor.desk.settled();
  system.escalations.answer(raise(system, 'ci').id, 'try again');
  await system.supervisor.desk.settled();
  const events = system.store.supervisor.undeliveredEvents(GOAL).map((e) => e.summary);
  const told = [...events, ...brain.turns.map((t) => t.message)].join('\n');
  assert.match(told, /ask answered: "PR #12 is stuck" — try again/);
  system.store.close();
});

test('an expired build is retried with no supervisor pick, beside review comments that wait for one', async () => {
  const brain = new ScriptedBrain(async (_input, call) => {
    await call('hold', { reason: 'waiting on the operator' });
  });
  const comment = { id: 'c1', author: 'reviewer', body: 'Rename this', handled: false };
  const waiting = pull({
    ciStatus: 'pending',
    ciChecks: [EXPIRED],
    unresolvedComments: [comment] as PullRequest['unresolvedComments'],
  });
  const { system, requeued } = rig([waiting], brain);
  await system.harness.runCycle('manual');
  await system.supervisor.desk.settled();
  assert.deepEqual(requeued, ['eval-1']);
  assert.deepEqual(system.store.tasks.listTasks(), [], 'the comments still wait for a pick');
  const offered = system.supervisor.deps.menu.menuFor(GOAL).map((m) => m.rule);
  assert.ok(offered.includes('pr-review-comment'), offered.join());
  assert.ok(!offered.includes('pr-ci-gate'), 'the retry is not the supervisor’s to hold');

  await system.harness.runCycle('manual');
  assert.equal(requeued.length, 1, 'the cooldown still spaces the retries');
  system.store.close();
});

test('retries that are spent are put to the operator without a pick', async () => {
  const brain = new ScriptedBrain(async (_input, call) => {
    await call('hold', { reason: 'waiting' });
  });
  const { system, requeued } = rig([pull({ ciStatus: 'pending', ciChecks: [EXPIRED] })], brain);
  for (let i = 0; i < 3; i += 1)
    system.store.decisions.recordDecision({
      cycleId: `earlier-${i}`,
      action: { type: 'requeue_ci_check', reason: 'expired', originRef: `pr:${PR}:ci-gate` },
      outcome: 'executed',
      detail: 'queued',
    });
  await system.harness.runCycle('manual');
  assert.deepEqual(requeued, []);
  const [esc] = system.store.escalations.listOpenEscalations();
  assert.equal(esc?.context.originRef, `pr:${PR}:ci-gate`);
  assert.deepEqual(esc?.context.ciChecks, ['build']);
  system.store.close();
});

async function carded(prompt = `Merge PR #${PR}?`) {
  const brain = new ScriptedBrain(async (_input, call) => {
    await call('ask_operator', { prompt, situation: 'It is ready.', expected: 'Merge it', reason: 'yours to merge' });
  });
  const r = rig([pull()], brain);
  r.system.store.world.setWorldBaseline(r.world);
  r.system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'news', dedupeKey: 'n1' });
  r.system.supervisor.desk.run();
  await r.system.supervisor.desk.settled();
  const [card] = r.system.store.escalations.listOpenEscalations();
  assert.ok(card);
  const merged = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    const [event] = r.system.store.world.recordWorldEvents([
      { kind: 'pr_merged', ref: `pr:${PR}`, summary: `PR #${PR} merged` },
    ]);
    r.system.supervisor.events.enqueue({
      goal: GOAL,
      kind: 'world',
      summary: event!.summary,
      payload: { kind: event!.kind, ref: event!.ref },
      dedupeKey: `world:${event!.id}`,
    });
    r.system.supervisor.desk.run();
    await r.system.supervisor.desk.settled();
  };
  return { ...r, brain, card, merged };
}

test('a card naming a pull request that has merged says so in the wake, and its supervisor takes it down', async () => {
  const { system, brain, card, merged } = await carded();
  brain.set(async (_input, call) => {
    const other = await call('card_withdraw', { card: 'esc_nope', reason: 'moot' });
    assert.equal(other.isError, true);
    const done = await call('card_withdraw', { card: card.id, reason: 'PR #12 merged' });
    assert.notEqual(done.isError, true);
    const again = await call('card_withdraw', { card: card.id, reason: 'PR #12 merged' });
    assert.match(again.content[0]!.text, /already dismissed/);
  });
  await merged();
  const message = brain.turns.at(-1)!.message;
  assert.match(message, /since you raised it: PR #12 merged\. .*card_withdraw/);
  assert.equal(system.store.escalations.getEscalation(card.id)?.status, 'dismissed');
  assert.deepEqual(system.store.supervisor.undeliveredEvents(GOAL), [], 'its own act wakes nobody');
  system.store.close();
});

test('a card with nothing new on it carries no note, and one supervisor cannot take down another’s', async () => {
  const { system, world, brain, card } = await carded();
  world.issues.push({ ...issue(), id: 'issue-8', number: 8 });
  system.store.world.setWorldBaseline(world);
  let refused = '';
  brain.set(async (_input, call) => {
    refused = (await call('card_withdraw', { card: card.id, reason: 'not mine' })).content[0]!.text;
  });
  system.supervisor.events.enqueue({ goal: 8, kind: 'world', summary: 'news', dedupeKey: 'n8' });
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
  assert.match(refused, /not a card of yours/);

  brain.set(() => undefined);
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'other', dedupeKey: 'n2' });
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
  assert.doesNotMatch(brain.turns.at(-1)!.message, /since you raised it/);
  system.store.close();
});

test('a withdrawn card tells the feature that passed it on, and is no advice anybody turned down', async () => {
  const { system, card } = await carded();
  const passed = system.escalations.create({
    type: 'answer_question',
    prompt: 'Keep the old export?',
    context: { supervisor: { goal: GOAL, kind: 'card' }, feature: 3, recommend: 'Yes' },
  });
  system.escalations.withdraw(passed, 'settled in review');
  const heard = system.store.supervisor.undeliveredEvents(3).map((e) => e.summary);
  assert.ok(heard.includes(`#${GOAL}'s question "Keep the old export?" dismissed`), heard.join());
  assert.deepEqual(system.store.supervisor.undeliveredEvents(GOAL), []);
  assert.equal(adviceTaken(system.store.escalations.getEscalation(passed.id)!), null);
  assert.equal(system.store.escalations.getEscalation(card.id)?.status, 'open');
  system.store.close();
});

test('a bare number is news only for a pull request the goal delivers', async () => {
  const { system } = await carded();
  const raised = (prompt: string): Escalation =>
    system.escalations.create({
      type: 'answer_question',
      prompt,
      context: { supervisor: { goal: GOAL, kind: 'card' } },
    });
  const cards = [raised('Should #101 stay?'), raised('Is PR #101 ours?'), raised(`Ship #${PR}?`)];
  await new Promise((resolve) => setTimeout(resolve, 5));
  system.store.world.recordWorldEvents(
    [101, PR].map((n) => ({ kind: 'pr_merged' as const, ref: `pr:${n}`, summary: `PR #${n} merged` })),
  );
  assert.deepEqual(
    cards.map((c) => cardNews(system.store, c)?.summary ?? null),
    [null, 'PR #101 merged', `PR #${PR} merged`],
  );
  system.store.close();
});

test('a pull request worker that ends with a question open is not the operator dismissing it', async () => {
  const brain = new ScriptedBrain(() => undefined);
  const { system } = rig([pull()], brain);
  await system.harness.runCycle('manual');
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'news', dedupeKey: 'n1' });
  await system.supervisor.desk.settled();
  system.escalations.create({
    type: 'answer_question',
    prompt: 'Which build?',
    context: { originRef: `pr:${PR}:ci` },
    agentId: 'agent_gone',
  });
  system.escalations.dismissEscalationsForAgent('agent_gone', 'agent failed; nobody is left to answer');
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
  const said = [
    ...system.store.supervisor.undeliveredEvents(GOAL).map((e) => `[${e.kind}] ${e.summary}`),
    ...brain.turns.map((t) => t.message),
  ].join('\n');
  assert.match(said, /\[world\] the harness took down an ask.*"Which build\?" — agent failed/);
  assert.doesNotMatch(said, /\[operator_answered\]/);
  system.store.close();
});

test('an ask chasing one on the goal’s pull request is refused', async () => {
  const { system, brain } = await carded();
  const esc = raise(system, 'ci');
  let said = '';
  brain.set(async (_input, call) => {
    const asked = { situation: 'Stuck.', expected: 'Answer it', reason: 'yours' };
    said = (await call('ask_operator', { prompt: `Please answer ${esc.id}`, ...asked })).content[0]!.text;
  });
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'more', dedupeKey: 'n3' });
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
  assert.match(said, /already on Needs you/);
  system.store.close();
});

test('a card left standing in the face of that news does not count as a wait: one look again, then it does', async () => {
  const { system, brain, card, merged } = await carded();
  brain.set(async (_input, call) => {
    await call('hold', { reason: 'the operator has the card' });
  });
  await merged();
  const [net] = system.store.supervisor.pendingTimers(GOAL);
  assert.equal(net?.note, RECHECK_NOTE);

  system.store.supervisor.markTimerFired(net!.id);
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'timer', summary: RECHECK_NOTE, dedupeKey: 'recheck' });
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
  assert.deepEqual(system.store.supervisor.pendingTimers(GOAL), [], 'having looked twice, the card is a wait');
  assert.deepEqual(
    system.store.escalations.listOpenEscalations().map((e) => e.id),
    [card.id],
    'and no second card is raised',
  );
  system.store.close();
});
