import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { ingestPlanDocument } from '../src/plans/planIngest.js';
import { parsePlanDocument } from '../src/plans/planDocument.js';
import { proposePlanAmendment } from '../src/plans/planAmendment.js';
import { uncardedAmendments } from '../src/plans/amendmentCards.js';
import { uncardedAmendmentRows } from '../src/asks/amendmentAsks.js';
import { briefLines, goalBrief } from '../src/supervisor/goalBrief.js';
import { supervisorMenus } from '../src/supervisor/menus.js';
import type { AskInputs } from '../src/asks/queue.js';
import type { Plan, PlanAmendmentAuthor } from '../src/types.js';
import { loadSupervisedConfig } from './support/config.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/moves.md#an-operators-amendment-goes-straight-to-the-operator
// → docs/spec/needs-you.md#an-amendment-nobody-was-asked-about

const GOAL = 12;
const LATER = Date.now() + 60 * 60 * 1000;

function supervised(): System {
  return buildSystem(loadSupervisedConfig({ dbPath: ':memory:', labelPrefix: '', heartbeatIntervalMs: 999_999 }), {
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    supervisorBrain: new ScriptedBrain(),
    errorMirror: () => {},
  });
}

function runningPlan(system: System): Plan {
  system.connector.inject({ kind: 'new_issue', number: GOAL, title: 'Big thing', body: 'Several PRs.' });
  const doc = parsePlanDocument(
    JSON.stringify({
      version: 1,
      reason: 'Schema first.',
      parts: [
        { slug: 'schema', title: 'Schema', scope: 'src/store', dependsOn: [] },
        { slug: 'api', title: 'API', scope: 'src/api', dependsOn: ['schema'] },
      ],
    }),
  );
  assert.ok(doc.ok);
  const { plan } = ingestPlanDocument(system.store, { doc: doc.document, originRef: `issue:${GOAL}`, title: 'Big' });
  system.store.plans.setPlanStatus(plan.id, 'active');
  system.store.supervisor.ensure(GOAL);
  return system.store.plans.getPlan(plan.id)!;
}

function amend(system: System, plan: Plan, author: PlanAmendmentAuthor): string {
  const res = proposePlanAmendment(system.store, {
    plan,
    document: {
      version: 1,
      reason: 'The api part can start now.',
      parts: [
        { slug: 'schema', title: 'Schema', scope: 'src/store', dependsOn: [] },
        { slug: 'api', title: 'API', scope: 'src/api', dependsOn: [] },
      ],
    },
    note: 'The column is already there.',
    author,
    authorRef: author === 'agent' ? 'task-1' : null,
  });
  assert.ok(res.ok, res.ok ? '' : res.error);
  return res.proposed.amendment.id;
}

const cards = (system: System): string[] =>
  system.store.escalations
    .listProposals()
    .filter((p) => p.kind === 'plan_amendment' && p.status === 'pending')
    .map((p) => p.id);

const amendmentLine = (system: System): string =>
  briefLines(GOAL, goalBrief(system.store, GOAL)).find((l) => l.startsWith('- Plan amendment'))!;

test("the operator's own amendment raises its card on the next cycle, with no supervisor pick", async () => {
  const system = supervised();
  const plan = runningPlan(system);
  amend(system, plan, 'operator');

  await system.harness.runCycle('manual');
  assert.equal(cards(system).length, 1, 'the card is up without a pick');
  assert.equal(system.store.supervisor.pendingPicks().length, 0);
  assert.deepEqual(
    supervisorMenus(system.store)
      .menuFor(GOAL)
      .filter((m) => m.type === 'propose_plan_amendment'),
    [],
    'it is never offered on the menu',
  );
  assert.match(amendmentLine(system), new RegExp(`on the operator's card ${cards(system)[0]}`));
  assert.deepEqual(uncardedAmendments(system.store, LATER, 0), []);
  await system.harness.idle();
  system.store.close();
});

test("an agent's amendment waits on the menu, and the wake says it has no card", async () => {
  const system = supervised();
  const plan = runningPlan(system);
  amend(system, plan, 'agent');

  await system.harness.runCycle('manual');
  assert.deepEqual(cards(system), []);
  assert.ok(
    supervisorMenus(system.store)
      .menuFor(GOAL)
      .some((m) => m.type === 'propose_plan_amendment'),
    'it is offered to the supervisor',
  );
  assert.match(amendmentLine(system), /NO card — nobody has been asked/);
  await system.harness.idle();
  system.store.close();
});

test('an amendment a supervisor wake passed over with no card becomes an ask on Needs you', async () => {
  const system = supervised();
  const plan = runningPlan(system);
  const id = amend(system, plan, 'agent');

  assert.deepEqual(uncardedAmendments(system.store, LATER, 0), [], 'its supervisor has not looked yet');
  assert.deepEqual(uncardedAmendments(system.store, Date.now(), 60_000), [], 'nor has a cycle passed');

  system.store.supervisor.startWake(GOAL, 'wake-1');
  system.store.supervisor.endWake('wake-1', 'ok', null);
  const stuck = uncardedAmendments(system.store, LATER, 0);
  assert.deepEqual(
    stuck.map((a) => [a.amendmentId, a.goal, a.author]),
    [[id, GOAL, 'agent']],
  );

  const rows = uncardedAmendmentRows({
    uncardedAmendments: stuck,
    world: { issues: [], takenAt: '', pullRequests: [], closedPullRequests: [] },
    refUrls: {},
  } as unknown as AskInputs);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.kind, 'amendment');
  assert.deepEqual(rows[0]!.subject, { type: 'plan_amendment', amendmentId: id });
  assert.equal(rows[0]!.goalRef, `issue:${GOAL}`);
  system.store.close();
});

test("an operator's amendment with no card a cycle on is an ask without any wake", () => {
  const system = supervised();
  const plan = runningPlan(system);
  amend(system, plan, 'operator');
  assert.equal(uncardedAmendments(system.store, LATER, 1000).length, 1);
  system.store.close();
});
