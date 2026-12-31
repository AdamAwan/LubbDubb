import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PUSH_LIFTS } from '../src/dispatcher/admission.js';
import type { DispatchContext } from '../src/dispatcher/dispatcher.js';
import { RuleDispatcher } from '../src/dispatcher/ruleDispatcher.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import { REVIEW_WAIT_MS, SEND_BACKS_MAX, sentBackNote } from '../src/plans/featureReview.js';
import { isNote } from '../src/plans/caveatRules.js';
import { planCaveats } from '../src/plans/planCaveats.js';
import { refusePlan } from '../src/plans/planApproval.js';
import { validatePlanDocument } from '../src/plans/planDocument.js';
import { ingestPlanDocument } from '../src/plans/planIngest.js';
import { DEFAULT_PLANNING, issueOrigin, planOrigin } from '../src/plans/planning.js';
import { alignmentNoteFor } from '../src/supervisor/feature/alignment.js';
import { askForBrief, briefHoldFor, settleBriefs } from '../src/supervisor/feature/briefs.js';
import type { TurnInput } from '../src/supervisor/brain.js';
import type { Issue, Plan } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';
import { spentAppraisalAttempts } from './support/plans.js';
import { ScriptedBrain, type ToolCaller } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/feature-supervisor.md#the-brief, #sending-it-back

const FEATURE = 50;
const GOAL = 12;
const LONE = 30;
const HALF_HOUR_ON = (): string => new Date(Date.now() + REVIEW_WAIT_MS + 60_000).toISOString();
const NOW = (): string => new Date().toISOString();

type Script = (input: TurnInput, call: ToolCaller) => Promise<void>;

function build(): { system: System; brain: ScriptedBrain } {
  const brain = new ScriptedBrain();
  const config = loadConfig({ dbPath: ':memory:' });
  const system = buildSystem(config, {
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    supervisorBrain: brain,
    errorMirror: () => {},
  });
  return { system, brain };
}

async function placed(before: (system: System) => void = () => {}): Promise<{ system: System; brain: ScriptedBrain }> {
  const bench = build();
  const { system } = bench;
  const inject = (number: number, title: string, body: string) =>
    system.connector.inject({ kind: 'new_issue', number, title, body });
  inject(FEATURE, 'One filter bar', 'Every page filters the same way.');
  inject(GOAL, 'Filter returns', 'Staff can filter returns by date.');
  inject(LONE, 'A lone fix', 'no feature');
  const state = await system.connector.getState();
  for (const issue of state.issues as Issue[]) {
    issue.issueType = issue.number === FEATURE ? 'Feature' : 'User Story';
    if (issue.number === GOAL)
      issue.parent = {
        number: FEATURE,
        title: 'One filter bar',
        issueType: 'Feature',
        workItemState: 'Active',
        state: 'open',
      };
  }
  system.store.world.setWorldBaseline(state);
  before(system);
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

function asFeature(brain: ScriptedBrain, script: Script): void {
  brain.set(async (input, call) => {
    if (input.goal === FEATURE) await script(input, call);
    else await call('hold', { reason: 'nothing to do' });
  });
}

function ok(result: ToolCallResult): Record<string, unknown> {
  assert.equal(result.isError === true, false, result.content[0]?.text);
  return JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>;
}

function propose(system: System, extra: Record<string, unknown> = {}): Plan {
  const parsed = validatePlanDocument({
    version: 1,
    reason: 'One change.',
    approach: 'Copy the filter the orders page has.',
    parts: [{ slug: 'whole', title: 'A returns filter', scope: 'src/returns/' }],
    ...extra,
  });
  assert.ok(parsed.ok, parsed.ok ? '' : parsed.error);
  return ingestPlanDocument(system.store, { doc: parsed.document, originRef: issueOrigin(GOAL), title: 'Returns' })
    .plan;
}

const planOf = (system: System): Plan => system.store.plans.getPlanByOrigin(issueOrigin(GOAL))!;
const holdOf = (system: System) => briefHoldFor(system.supervisor.deps);
const caveatsOf = (plan: Plan) => planCaveats(plan, { number: GOAL } as unknown as Issue, [], []);

const BRIEF = {
  goal: GOAL,
  brief: 'Staff lose time because every page filters differently. This is the first page on the shared bar.',
  basis: [{ from: 'judgement', quote: 'nothing written says it' }],
  leaveBehind: 'Each page has its own filter. Use the shared bar, though nothing else does yet.',
  reason: 'the direction is not on the story',
};

const WRONG_WAY = 'This gives returns its own filter, which is what we are replacing. Put it in the shared bar.';

test('a new goal waits for its feature’s brief, and its planner is handed it with the feature’s ticket', async () => {
  const { system, brain } = await placed();
  assert.match(holdOf(system)(GOAL, NOW()) ?? '', /supervisor of feature #50 is writing its planner a brief/);
  assert.equal(holdOf(system)(LONE, NOW()), null, 'a goal under no feature waits for nothing');
  assert.equal(holdOf(system)(GOAL, HALF_HOUR_ON()), null, 'a feature that never answers delays it, never holds it');

  let message = '';
  asFeature(brain, async (input, call) => {
    message = input.message;
    ok(await call('brief_goal', BRIEF));
  });
  await wakeAll(system);
  assert.match(message, /## Goals to brief/);
  assert.match(message, /### #12 Filter returns/);
  assert.match(message, /Reuse is the default/);
  assert.equal(holdOf(system)(GOAL, NOW()), null);

  const note = alignmentNoteFor(system.supervisor.deps);
  const plan = note(GOAL, 'plan');
  assert.match(plan, /Every page filters the same way/, 'the feature’s own ticket');
  assert.match(plan, /every page filters differently/);
  assert.match(plan, /Do not follow what the code does today here: Each page has its own filter/);
  assert.match(plan, /Reusing what is there is the default/);
  assert.match(note(GOAL, 'build'), /every page filters differently/, 'its builder reads the brief too');
  assert.equal(note(LONE, 'plan'), '');
});

test('the planner rule holds a goal being briefed, then sends its planner the brief; a push lifts the hold', async () => {
  const { system, brain } = await placed();
  const decide = (extra: Partial<DispatchContext> = {}) =>
    new RuleDispatcher({
      planning: DEFAULT_PLANNING,
      briefHold: holdOf(system),
      alignmentNote: alignmentNoteFor(system.supervisor.deps),
    }).decide({
      world: { ...system.store.world.getWorldBaseline()!, takenAt: NOW() },
      tasks: [],
      agents: [],
      openEscalations: [],
      queuedJobs: [],
      agentHeadroom: 5,
      recentDecisions: [GOAL, LONE, FEATURE].flatMap((n) => spentAppraisalAttempts(n)),
      ...extra,
    });
  const planner = async (extra?: Partial<DispatchContext>) => {
    const { actions, upcoming } = await decide(extra);
    return {
      action: actions.find((a) => a.type === 'dispatch_code_agent' && a.originRef === planOrigin(GOAL)),
      queued: upcoming?.find((q) => q.origin === planOrigin(GOAL)),
    };
  };
  const held = await planner();
  assert.equal(held.action, undefined);
  assert.equal(held.queued?.status, 'briefing');
  assert.match(held.queued?.reason ?? '', /writing its planner a brief/);

  asFeature(brain, async (_input, call) => {
    ok(await call('brief_goal', BRIEF));
  });
  await wakeAll(system);
  const sent = await planner();
  assert.match(
    sent.action?.type === 'dispatch_code_agent' ? sent.action.prompt : '',
    /Do not follow what the code does/,
  );

  const plan = { ...propose(system), status: 'planning' as const };
  const replanned = await planner({
    plans: [{ ...plan, featureSentBack: [{ feature: FEATURE, note: WRONG_WAY, at: NOW() }] }],
    planParts: [],
  });
  assert.match(
    replanned.action?.type === 'dispatch_code_agent' ? replanned.action.prompt : '',
    /## The feature’s supervisor sent this plan back[\s\S]*what we are replacing/,
  );
  assert.ok(PUSH_LIFTS.has('briefing'));
});

test('a goal can wait on a question the feature asked, and is briefed once it is answered', async () => {
  const { system, brain } = await placed();
  let card = '';
  asFeature(brain, async (_input, call) => {
    const bad = await call('brief_goal', { goal: GOAL, waitsOn: 'nope', reason: 'r' });
    assert.equal(bad.isError, true);
    const asked = ok(
      await call('ask_operator', {
        prompt: 'Is the shared bar replacing the page filters?',
        situation: 'Two ways of filtering exist.',
        expected: 'Say which one this feature keeps.',
        options: ['Replace', 'Keep both'],
        recommend: 'Replace',
        recommend_why: 'one way is easier to learn',
        reason: 'the ticket does not say',
      }),
    );
    card = String(asked.card);
    ok(await call('brief_goal', { goal: GOAL, waitsOn: card, reason: 'the direction is not settled' }));
  });
  await wakeAll(system);
  assert.match(holdOf(system)(GOAL, HALF_HOUR_ON()) ?? '', /asked a question/, 'the half hour does not run meanwhile');

  system.store.escalations.answerEscalation(card, 'Replace');
  assert.notEqual(holdOf(system)(GOAL, HALF_HOUR_ON()), null, 'no planner slips in before the brief');
  settleBriefs(system.supervisor.deps);
  assert.equal(system.store.features.briefOf(GOAL)?.status, 'due');
  assert.equal(holdOf(system)(GOAL, HALF_HOUR_ON()), null);

  let asked = '';
  asFeature(brain, async (input, call) => {
    asked = input.message;
    await call('hold', { reason: 'nothing to add' });
  });
  await wakeAll(system);
  assert.match(asked, /what #12's brief waited on is settled/, 'the feature is woken to write it');
  assert.equal(holdOf(system)(GOAL, NOW()), null, 'and a turn that writes none frees the goal at once');
});

test('a goal placed again under the feature that briefed it keeps its brief', async () => {
  const { system, brain } = await placed();
  asFeature(brain, async (_input, call) => {
    ok(await call('brief_goal', BRIEF));
  });
  await wakeAll(system);
  askForBrief(system.supervisor.deps, FEATURE, GOAL);
  assert.equal(system.store.features.briefOf(GOAL)?.status, 'given');
});

test('a brief nobody writes is passed on: at the end of the turn, and not asked for where a plan exists', async () => {
  const { system, brain } = await placed();
  asFeature(brain, async (_input, call) => {
    ok(await call('hold', { reason: 'nothing to add' }));
  });
  await wakeAll(system);
  assert.equal(system.store.features.briefOf(GOAL)?.status, 'passed');
  assert.equal(holdOf(system)(GOAL, NOW()), null);

  const planned = await placed((s) => void propose(s));
  assert.equal(planned.system.store.features.briefOf(GOAL), null);
});

test('a plan going the wrong way is sent back before the operator sees it, and says so when it arrives', async () => {
  const { system, brain } = await placed();
  propose(system);
  await desk(system);
  asFeature(brain, async (input, call) => {
    if (!/## Plans to review/.test(input.message)) return void (await call('hold', { reason: 'r' }));
    assert.match(input.message, /You are the senior here/);
    ok(
      await call('review_plan', {
        goal: GOAL,
        verdict: 'send_back',
        basis: [{ from: 'judgement', quote: 'nothing written says it' }],
        note: WRONG_WAY,
        reason: 'wrong direction',
      }),
    );
  });
  await wakeAll(system);
  const back = planOf(system);
  assert.equal(back.status, 'planning');
  assert.equal(back.featureReview?.status, 'sent_back');
  assert.match(sentBackNote(back), /what we are replacing/);
  assert.match(sentBackNote(back), /`conflicts`/, 'the planner has a way to disagree');
  assert.equal(system.store.escalations.pendingProposalFor('plan', planOrigin(GOAL)), null);

  propose(system, { approach: 'Add dates to the shared bar.' });
  const again = planOf(system);
  assert.equal(again.featureReview?.status, 'due', 'it is reviewed again');
  const said = caveatsOf(again).find((c) => c.id === 'feature-sent-back');
  assert.match(said?.label ?? '', /sent this plan back once before you saw it/);
  assert.ok(said && isNote(said), 'it holds nothing');
});

test('a third send-back is refused, and the operator sending a plan back starts the count again', async () => {
  const { system, brain } = await placed();
  const refused: string[] = [];
  asFeature(brain, async (input, call) => {
    if (!/## Plans to review/.test(input.message)) return void (await call('hold', { reason: 'r' }));
    const answer = await call('review_plan', {
      goal: GOAL,
      verdict: 'send_back',
      basis: [{ from: 'judgement', quote: 'nothing written says it' }],
      note: WRONG_WAY,
      reason: 'r',
    });
    if (answer.isError !== true) return;
    refused.push(answer.content[0]?.text ?? '');
    ok(await call('review_plan', { goal: GOAL, verdict: 'concerns', note: WRONG_WAY, reason: 'r' }));
  });
  for (let i = 0; i <= SEND_BACKS_MAX; i++) {
    propose(system);
    await desk(system);
    await wakeAll(system);
  }
  assert.equal(refused.length, 1);
  assert.match(refused[0] ?? '', /already sent back 2 times/);
  const settled = planOf(system);
  assert.equal(settled.status, 'awaiting_approval');
  assert.deepEqual(
    caveatsOf(settled).map((c) => c.id),
    ['feature-review', 'feature-sent-back'],
    'the operator reads the concern and that it was sent back',
  );
  refusePlan(system.store, settled.id, settled.originRef, 'Build it as the feature says.');
  assert.deepEqual(planOf(system).featureSentBack, []);
});

test('sending a plan back does not spend the planner’s attempts', async () => {
  const { system, brain } = await placed();
  propose(system);
  await desk(system);
  asFeature(brain, async (_input, call) => {
    await call('review_plan', {
      goal: GOAL,
      verdict: 'send_back',
      basis: [{ from: 'judgement', quote: 'nothing written says it' }],
      note: WRONG_WAY,
      reason: 'r',
    });
  });
  await wakeAll(system);
  assert.ok(
    system.store.decisions.listDecisions(20).some((d) => d.action.settlesOrigin === planOrigin(GOAL)),
    'the attempts on the plan start again',
  );
});

test('the feature’s own replan keeps the count, and an unknown for a person is never sent to a planner', async () => {
  const { system, brain } = await placed();
  propose(system);
  await desk(system);
  let refused = '';
  asFeature(brain, async (_input, call) => {
    const review = {
      goal: GOAL,
      verdict: 'send_back',
      basis: [{ from: 'judgement', quote: 'nothing written says it' }],
      note: WRONG_WAY,
      reason: 'r',
    };
    const bad = await call('review_plan', { ...review, unknowns: 'Do customers need archived rows?' });
    refused = bad.content[0]?.text ?? '';
    ok(await call('review_plan', { ...review, undeclared: { label: 'misread', line: 'It misses the shared bar.' } }));
  });
  await wakeAll(system);
  assert.match(refused, /only a person can/);
  assert.match(sentBackNote(planOf(system)), /Not declared by the planner: It misses the shared bar/);

  propose(system);
  system.supervisor.deps.replan(planOf(system), { by: `feature #${FEATURE}`, why: 'main moved', at: NOW() });
  assert.equal(planOf(system).featureSentBack?.length, 1);
  propose(system);
  system.supervisor.deps.replan(planOf(system), { by: 'operator', why: 'again', at: NOW() });
  assert.equal(planOf(system).featureSentBack?.length, 0);
});
