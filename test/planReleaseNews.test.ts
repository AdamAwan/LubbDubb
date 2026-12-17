import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { ingestPlanDocument } from '../src/plans/planIngest.js';
import { parsePlanDocument } from '../src/plans/planDocument.js';
import { planProposalRef } from '../src/proposals/proposals.js';
import { refusePlan } from '../src/plans/planApproval.js';
import { renderFeatureWakeMessage } from '../src/supervisor/feature/featureWake.js';
import { briefLines, goalBrief, goalPlanState } from '../src/supervisor/goalBrief.js';
import type { Action } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig } from './support/config.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/planning.md#a-release-is-news

const GOAL = 12;
const ORIGIN = `issue:${GOAL}`;

function planned(): { system: System; planId: string; proposalId: string } {
  const system = buildSystem(loadSupervisedConfig({ dbPath: ':memory:' }), {
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    supervisorBrain: new ScriptedBrain(),
    errorMirror: () => {},
  });
  system.connector.inject({ kind: 'new_issue', number: GOAL, title: 'Big thing', body: 'Several PRs.' });
  const doc = parsePlanDocument(
    JSON.stringify({
      version: 1,
      reason: 'Model first.',
      parts: ['model', 'api'].map((slug) => ({ slug, title: slug, scope: `src/${slug}/`, dependsOn: [] })),
    }),
  );
  assert.ok(doc.ok);
  ingestPlanDocument(system.store, { doc: doc.document, originRef: ORIGIN, title: 'Big thing' });
  const plan = system.store.plans.getPlanByOrigin(ORIGIN)!;
  assert.equal(plan.status, 'awaiting_approval');
  const proposal = system.store.escalations.createProposal({
    kind: 'plan',
    ref: planProposalRef(ORIGIN),
    action: { type: 'propose_plan', planId: plan.id, originRef: ORIGIN } as unknown as Action,
    escalationId: null,
  });
  return { system, planId: plan.id, proposalId: proposal.id };
}

test('a plan released in the cockpit reaches its goal’s supervisor as news that lifts a gate kept in notes', async () => {
  const { system, planId, proposalId } = planned();
  const accepted = await system.proposals.accept(proposalId);
  assert.ok(accepted && 'outcome' in accepted && accepted.outcome === 'performed');
  assert.equal(system.store.plans.getPlan(planId)!.status, 'active');

  const news = system.store.supervisor
    .undeliveredEvents(GOAL)
    .filter((e) => e.kind === 'operator_answered' && e.payload.kind === 'plan_released');
  assert.equal(news.length, 1);
  assert.match(news[0]!.summary, /plan released by the operator: model, api/);
  assert.match(String(news[0]!.payload.text), /do not ask to stop them/);
  system.store.close();
});

test('the goal brief says who released the plan and when, so a gate in notes reads as stale', async () => {
  const { system, proposalId } = planned();
  const before = briefLines(GOAL, goalBrief(system.store, GOAL)).find((l) => l.startsWith('- Plan:'))!;
  assert.doesNotMatch(before, /released by/);

  await system.proposals.accept(proposalId);
  const after = briefLines(GOAL, goalBrief(system.store, GOAL)).find((l) => l.startsWith('- Plan:'))!;
  assert.match(after, /^- Plan: active; parts: model \(\w+\), api \(\w+\) — released by the operator at \S+/);
  assert.match(after, /a gate your notes still hold on it is stale/);
  system.store.close();
});

test('a plan sent back to a planner after its release no longer reads as released', async () => {
  const { system, planId, proposalId } = planned();
  await system.proposals.accept(proposalId);
  system.store.plans.setPlanStatus(planId, 'awaiting_approval');
  refusePlan(system.store, planId, ORIGIN, 'rethink it');
  assert.equal(system.store.plans.getPlan(planId)!.status, 'planning');
  const line = briefLines(GOAL, goalBrief(system.store, GOAL)).find((l) => l.startsWith('- Plan:'))!;
  assert.doesNotMatch(line, /released by/);
  assert.deepEqual(goalPlanState(system.store, GOAL), { text: 'plan planning', released: false });
  system.store.close();
});

test('a feature wake shows each goal’s release, and says released workers are not to be stopped', async () => {
  const { system, proposalId } = planned();
  const render = () =>
    renderFeatureWakeMessage({
      feature: 50,
      issue: null,
      goals: [{ goal: GOAL, title: 'Big thing', state: 'open', plan: goalPlanState(system.store, GOAL) }],
      questions: [],
      events: [],
      cards: [],
      timers: [],
      notes: '',
      renewed: false,
      sources: null,
    });
  assert.match(render(), /#12 Big thing \(open\) — plan awaiting_approval\n/);
  assert.doesNotMatch(render(), /Never ask to stop/);

  await system.proposals.accept(proposalId);
  assert.match(render(), /#12 Big thing \(open\) — plan active, released by the operator at \S+/);
  assert.match(render(), /Never ask to stop them/);
  system.store.close();
});
