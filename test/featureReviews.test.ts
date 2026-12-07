import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Config } from '../src/config/config.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import { conflictsNote, featureReviewNote, REVIEW_WAIT_MS, reviewHolds } from '../src/plans/featureReview.js';
import { planCaveats } from '../src/plans/planCaveats.js';
import { validatePlanDocument } from '../src/plans/planDocument.js';
import { ingestPlanDocument } from '../src/plans/planIngest.js';
import { alignmentNoteFor } from '../src/supervisor/feature/alignment.js';
import { FEATURE_TOOL_NAMES } from '../src/supervisor/feature/featureTools.js';
import type { TurnInput } from '../src/supervisor/brain.js';
import type { Issue, Plan } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { ScriptedBrain, type ToolCaller } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/22-feature-supervisor.md#the-plan, #the-whole, #building-to-the-ruling

const FEATURE = 50;
const GOAL = 12;
const LONE = 30;

type Script = (input: TurnInput, call: ToolCaller) => Promise<void>;

function build(
  supervisor: Partial<Config['supervisor']> = {},
  sources: Partial<Config['sources']> = {},
): { system: System; brain: ScriptedBrain } {
  const brain = new ScriptedBrain();
  const base = loadConfig({ dbPath: ':memory:' });
  const config = loadConfig({
    dbPath: ':memory:',
    supervisor: { ...base.supervisor, ...supervisor },
    sources: { ...base.sources, ...sources },
  });
  const system = buildSystem(config, {
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    supervisorBrain: brain,
    errorMirror: () => {},
  });
  return { system, brain };
}

async function placed(
  supervisor: Partial<Config['supervisor']> = {},
  sources: Partial<Config['sources']> = {},
): Promise<{ system: System; brain: ScriptedBrain }> {
  const bench = build(supervisor, sources);
  const { system } = bench;
  system.connector.inject({ kind: 'new_issue', number: FEATURE, title: 'Account export', body: 'Export it all.' });
  system.connector.inject({ kind: 'new_issue', number: GOAL, title: 'Export as CSV', body: 'CSV, comma separated' });
  system.connector.inject({ kind: 'new_issue', number: LONE, title: 'A lone fix', body: 'no feature' });
  const state = await system.connector.getState();
  for (const issue of state.issues as Issue[]) {
    if (issue.number === FEATURE) issue.issueType = 'Feature';
    else issue.issueType = 'User Story';
    if (issue.number === GOAL)
      issue.parent = {
        number: FEATURE,
        title: 'Account export',
        issueType: 'Feature',
        workItemState: 'Active',
        state: 'open',
      };
  }
  system.store.world.setWorldBaseline(state);
  for (const goal of [GOAL, LONE])
    system.supervisor.events.enqueue({ goal, kind: 'world', summary: `news of #${goal}`, dedupeKey: `news:${goal}` });
  await desk(system);
  return bench;
}

async function desk(system: System): Promise<void> {
  system.supervisor.features.run();
  await system.supervisor.features.settled();
}

async function wakeAll(system: System): Promise<void> {
  for (let i = 0; i < 6 && system.store.supervisor.goalsWithUndeliveredEvents().length > 0; i++) {
    system.supervisor.desk.run();
    await system.supervisor.desk.settled();
  }
}

function scripted(brain: ScriptedBrain, byGoal: Record<number, Script>): void {
  brain.set(async (input, call) => {
    const script = byGoal[input.goal];
    if (script !== undefined) await script(input, call);
    else await call('hold', { reason: 'nothing to do' });
  });
}

function json(result: ToolCallResult): Record<string, unknown> {
  assert.equal(result.isError === true, false, result.content[0]?.text);
  return JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>;
}

function propose(system: System, goal: number, extra: Record<string, unknown> = {}): Plan {
  const parsed = validatePlanDocument({
    version: 1,
    reason: 'One change.',
    approach: 'Write the export.',
    parts: [{ slug: 'whole', title: 'The export', scope: 'src/export/' }],
    ...extra,
  });
  assert.ok(parsed.ok, parsed.ok ? '' : parsed.error);
  return ingestPlanDocument(system.store, { doc: parsed.document, originRef: `issue:${goal}`, title: `Goal ${goal}` })
    .plan;
}

function plan(system: System, goal: number): Plan {
  const found = system.store.plans.getPlanByOrigin(`issue:${goal}`);
  assert.ok(found);
  return found;
}

const CONFLICT = 'The ticket says comma separated; every export in src/export/ is semicolon separated.';

test('a proposed plan waits on its feature supervisor, whose ruling the ask carries and the goal hears', async () => {
  const { system, brain } = await placed();
  assert.ok(FEATURE_TOOL_NAMES.includes('review_plan'));
  propose(system, GOAL, { conflicts: CONFLICT });
  const due = plan(system, GOAL);
  assert.equal(due.featureReview?.status, 'due');
  assert.equal(reviewHolds(due, new Date().toISOString()), true, 'the ask is not raised before the feature is asked');

  await desk(system);
  assert.equal(plan(system, GOAL).featureReview?.status, 'pending');
  assert.equal(plan(system, GOAL).featureReview?.feature, FEATURE);

  let message = '';
  scripted(brain, {
    [FEATURE]: async (input, call) => {
      message = input.message;
      json(
        await call('review_plan', {
          goal: GOAL,
          verdict: 'concerns',
          note: 'Keep semicolons: the ticket is stale. I have suggested the ticket change.',
          undeclared: { label: 'convention', line: 'It writes its own CSV quoting instead of the shared writer.' },
          reason: 'the plan follows a stale ticket',
        }),
      );
    },
  });
  await wakeAll(system);
  assert.match(message, /\[plan_proposed\]/);
  assert.match(message, /## Plans to review/);
  assert.match(message, /semicolon separated/, 'the declared conflict is in the wake');

  const reviewed = plan(system, GOAL);
  assert.equal(reviewed.featureReview?.status, 'concerns');
  assert.equal(reviewHolds(reviewed, new Date().toISOString()), false);
  const caveat = planCaveats(reviewed, { number: GOAL, linkedPrNumber: null } as unknown as Issue, [], []).find(
    (c) => c.id === 'feature-review',
  );
  assert.match(caveat?.detail ?? '', /Not declared by the planner: It writes its own CSV quoting/);
  assert.ok(planCaveats(reviewed, { number: GOAL } as unknown as Issue, [], []).some((c) => c.id === 'conflicts'));

  const told = brain.turns
    .filter((t) => t.goal === GOAL)
    .some((t) => /reviewed your plan \(concerns\)/.test(t.message));
  assert.ok(told, 'the goal hears the ruling as a feature_note');
  assert.equal(system.store.labels.useOf('send_back', `plan:${reviewed.id}`)?.label, 'convention');
});

test('an endorsement is a line on the ask; a plan with an undeclared conflict cannot be endorsed', async () => {
  const { system, brain } = await placed();
  propose(system, GOAL);
  await desk(system);
  const refused: string[] = [];
  scripted(brain, {
    [FEATURE]: async (_input, call) => {
      const bad = await call('review_plan', {
        goal: GOAL,
        verdict: 'endorse',
        note: 'Fine.',
        undeclared: { label: 'misread', line: 'x' },
        reason: 'r',
      });
      if (bad.isError === true) refused.push(bad.content[0]?.text ?? '');
      json(await call('review_plan', { goal: GOAL, verdict: 'endorse', note: 'Fits the feature.', reason: 'r' }));
    },
  });
  await wakeAll(system);
  assert.equal(refused.length, 1);
  const reviewed = plan(system, GOAL);
  assert.equal(reviewed.featureReview?.status, 'endorsed');
  assert.match(featureReviewNote(reviewed), /feature #50 reviewed this plan[\s\S]*endorses it: Fits the feature/);
});

test('where sources are shared a review must say what it searched, and an unknown is a tick, never an endorsement', async () => {
  const { system, brain } = await placed({}, { mcpConfig: 'sources.mcp.json', tools: ['mcp__desk__search'] });
  propose(system, GOAL, { openQuestions: 'Do customers need to share an export with a colleague?' });
  await desk(system);
  const refused: string[] = [];
  let message = '';
  const search = {
    source: 'mcp__desk__search',
    query: 'export share',
    found: 'Support ticket 812, a month old, asks to share exports.',
  };
  scripted(brain, {
    [FEATURE]: async (input, call) => {
      message = input.message;
      for (const bad of [
        { goal: GOAL, verdict: 'endorse', note: 'Fine.', reason: 'r' },
        { goal: GOAL, verdict: 'endorse', note: 'Fine.', searched: [search], unknowns: 'Who may see it?', reason: 'r' },
      ]) {
        const answer = await call('review_plan', bad);
        if (answer.isError === true) refused.push(answer.content[0]?.text ?? '');
      }
      json(
        await call('review_plan', {
          goal: GOAL,
          verdict: 'concerns',
          note: 'Sharing is asked for; I have suggested it for the ticket.',
          searched: [search],
          unknowns: 'Whether a shared export may include another team’s rows.',
          reason: 'a customer asked for sharing',
        }),
      );
    },
  });
  await wakeAll(system);
  assert.match(message, /Open questions the planner named: Do customers need to share/);
  assert.match(message, /search the project’s sources/);
  assert.equal(refused.length, 2);
  assert.match(refused[0] ?? '', /searched/);
  assert.match(refused[1] ?? '', /unknowns only a person can settle/);
  const caveat = planCaveats(plan(system, GOAL), { number: GOAL } as unknown as Issue, [], []).find(
    (c) => c.id === 'feature-review',
  );
  assert.match(caveat?.detail ?? '', /Unknown, for a person to settle: Whether a shared export/);
  assert.match(caveat?.detail ?? '', /Searched:\n- mcp__desk__search, "export share": Support ticket 812/);
});

test('with no sources shared a review needs no search', async () => {
  const { system, brain } = await placed();
  propose(system, GOAL);
  await desk(system);
  scripted(brain, {
    [FEATURE]: async (_input, call) => {
      json(await call('review_plan', { goal: GOAL, verdict: 'endorse', note: 'Fits.', reason: 'r' }));
    },
  });
  await wakeAll(system);
  assert.equal(plan(system, GOAL).featureReview?.status, 'endorsed');
});

test('a plan with no feature supervisor is not held; one left unreviewed is passed on, at the end of the turn or the wait', async () => {
  const { system, brain } = await placed();
  propose(system, LONE);
  await desk(system);
  assert.equal(plan(system, LONE).featureReview, null, 'no review is due without a feature supervisor');
  assert.equal(reviewHolds(plan(system, LONE), new Date().toISOString()), false);

  propose(system, GOAL);
  await desk(system);
  scripted(brain, {});
  await wakeAll(system);
  const passed = plan(system, GOAL);
  assert.equal(passed.featureReview?.status, 'passed');
  assert.match(featureReviewNote(passed), /did not review this plan \(its turn ended without an answer\)/);

  const stale = { ...passed, featureReview: { ...passed.featureReview!, status: 'pending' as const } };
  const later = new Date(Date.parse(stale.featureReview.at) + REVIEW_WAIT_MS + 1).toISOString();
  assert.equal(reviewHolds(stale, later), false, 'the ask goes out unreviewed after the wait even with no desk');
});

test('a pending review the feature does not reach in time is passed on by the desk', async () => {
  const { system } = await placed();
  propose(system, GOAL);
  await desk(system);
  assert.equal(plan(system, GOAL).featureReview?.status, 'pending');
  system.supervisor.deps.now = () => new Date(Date.now() + REVIEW_WAIT_MS + 60_000);
  await desk(system);
  assert.equal(plan(system, GOAL).featureReview?.status, 'passed');
});

test('with feature supervisors off no plan waits', async () => {
  const { system } = await placed({ feature: false });
  propose(system, GOAL);
  await desk(system);
  assert.equal(plan(system, GOAL).featureReview, null);
});

test('once every part is done the feature judges the whole; a miss is a card with the follow-up, nothing reopened', async () => {
  const { system, brain } = await placed();
  const proposed = propose(system, GOAL);
  system.store.plans.setPlanStatus(proposed.id, 'complete');
  await desk(system);
  assert.equal(plan(system, GOAL).featureCheck?.status, 'pending');

  let message = '';
  scripted(brain, {
    [FEATURE]: async (input, call) => {
      message = input.message;
      const refused = await call('judge_goal', { goal: GOAL, aligned: false, note: 'No header row.', reason: 'r' });
      assert.equal(refused.isError, true, 'a miss needs a follow-up');
      json(
        await call('judge_goal', {
          goal: GOAL,
          aligned: false,
          note: 'The export has no header row, which the feature needs for re-import.',
          followUp: 'Add a header row to the CSV export.',
          reason: 'the whole misses re-import',
        }),
      );
    },
  });
  await wakeAll(system);
  assert.match(message, /\[goal_built\]/);
  assert.match(message, /## Goals built, to check/);
  assert.equal(plan(system, GOAL).featureCheck?.status, 'misaligned');
  assert.equal(plan(system, GOAL).status, 'complete');
  const card = system.store.escalations
    .listOpenEscalations()
    .find((e) => e.prompt.includes('Follow-up I would file: Add a header row'));
  assert.ok(card, 'the operator gets the follow-up as a card');
});

test('an aligned whole is recorded; a plan completed with no feature is settled none', async () => {
  const { system, brain } = await placed();
  for (const goal of [GOAL, LONE]) system.store.plans.setPlanStatus(propose(system, goal).id, 'complete');
  await desk(system);
  assert.equal(plan(system, LONE).featureCheck?.status, 'none');
  scripted(brain, {
    [FEATURE]: async (_input, call) => {
      json(await call('judge_goal', { goal: GOAL, aligned: true, note: 'Does what the feature needs.', reason: 'r' }));
    },
  });
  await wakeAll(system);
  assert.equal(plan(system, GOAL).featureCheck?.status, 'aligned');
});

test('the builder and the reviewer are told what the work must line up with, and nothing where nothing is above it', async () => {
  const { system, brain } = await placed();
  propose(system, GOAL, { conflicts: CONFLICT });
  await desk(system);
  scripted(brain, {
    [FEATURE]: async (_input, call) => {
      json(await call('notes_write', { notes: 'Exports use the shared CSV writer.', reason: 'r' }));
      json(await call('review_plan', { goal: GOAL, verdict: 'endorse', note: 'Semicolons stand.', reason: 'r' }));
    },
  });
  await wakeAll(system);
  const note = alignmentNoteFor(system.supervisor.deps);
  const build = note(GOAL, 'build');
  assert.match(build, /## What this work must line up with/);
  assert.match(build, /semicolon separated/);
  assert.match(build, /Semicolons stand/);
  assert.match(build, /shared CSV writer/);
  assert.match(build, /`escalate` it/);
  assert.match(note(GOAL, 'review'), /`departures`/);
  assert.equal(note(LONE, 'build'), '');
});

test('a review that finds the diff departing from the plan tells the goal’s feature', async () => {
  const { system, brain } = await placed();
  system.connector.inject({
    kind: 'new_pr',
    number: 77,
    title: 'Export',
    branch: `issue/${GOAL}/whole`,
    baseBranch: 'main',
  });
  const state = await system.connector.getState();
  const baseline = system.store.world.getWorldBaseline()!;
  system.store.world.setWorldBaseline({ ...baseline, pullRequests: state.pullRequests });
  system.store.prReviews.recordPrReview({
    prNumber: 77,
    headSha: null,
    verdict: 'findings',
    summary: 'Adds a CSV export.',
    findings: ['Departs from the plan: writes commas'],
    departures: ['writes commas'],
    agentId: null,
  });
  await desk(system);
  await desk(system);
  const events = system.store.supervisor.undeliveredEvents(FEATURE).filter((e) => e.kind === 'review_departure');
  assert.equal(events.length, 1, 'told once');
  assert.match(events[0]!.summary, /PR #77 found it departing from the plan: writes commas/);
  scripted(brain, {});
  await wakeAll(system);
});

test('the planner is told to declare conflicts, and a declared one is a caveat ticked before approval', () => {
  assert.match(conflictsNote(), /`conflicts`/);
  assert.match(conflictsNote(), /Do not settle it yourself/);
  assert.match(conflictsNote(), /`openQuestions`/);
  const caveats = planCaveats(
    { risks: null, openQuestions: null, watchHint: null, conflicts: CONFLICT, featureReview: null },
    { number: GOAL, linkedPrNumber: null } as unknown as Issue,
    [],
    [],
  );
  assert.deepEqual(
    caveats.map((c) => c.id),
    ['conflicts'],
  );
});
