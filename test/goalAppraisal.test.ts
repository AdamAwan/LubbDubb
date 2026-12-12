import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RuleDispatcher } from '../src/dispatcher/ruleDispatcher.js';
import type { DispatchContext } from '../src/dispatcher/dispatcher.js';
import { issuePickupStatus } from '../src/dispatcher/issuePickup.js';
import { DEFAULT_COOLDOWN } from '../src/dispatcher/dispatchCooldown.js';
import { appraisalHold, goalFingerprint, hasWorkStarted, isAppraised } from '../src/intake/appraisal.js';
import { AppraisalDesk, renderAppraisalComment } from '../src/intake/appraisalDesk.js';
import { appraiserOrigin } from '../src/mcp/goalAppraisal.js';
import { MCP_TOOL_NAMES } from '../src/mcp/names.js';
import { loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';
import type { Agent, Decision, Issue, IssueAppraisal, Plan, Task, WorldSnapshot } from '../src/types.js';
import type { ActionSink } from '../src/sink/actionSink.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { spentPlannerAttempts } from './support/plans.js';
import { Store } from '../src/store/store.js';

const NOW = '2026-07-28T12:00:00.000Z';
const EARLIER = '2026-07-28T10:00:00.000Z';

function issue(over: Partial<Issue> = {}): Issue {
  return {
    id: 'i12',
    number: 12,
    title: 'Make it better',
    body: 'the thing should be better',
    labels: [],
    state: 'open',
    linkedPrNumber: null,
    ...over,
  };
}

function task(over: Partial<Task> = {}): Task {
  return {
    id: 't1',
    kind: 'code',
    title: 'Resolve issue #12',
    prompt: 'do it',
    branch: 'issue/12',
    originRef: 'issue:12',
    originTitle: null,
    originSummary: null,
    dispatchReason: null,
    status: 'done',
    agentId: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  };
}

function appraisal(over: Partial<IssueAppraisal> = {}): IssueAppraisal {
  const i = issue();
  return {
    originRef: 'issue:12',
    verdict: 'unclear',
    summary: 'Better how? There is no measure here I could tell "done" by.',
    missing: ['Better by what measure? Name the number or the behaviour that says it is done.'],
    goalRef: goalFingerprint(i.title, i.body),
    by: 'appraiser',
    proposedProfile: null,
    profileAnsweredAt: null,
    proposedParent: null,
    parentSettledAt: null,
    proposedAreaPath: null,
    areaPathSettledAt: null,
    kind: null,
    agentId: null,
    taskId: null,
    commentRef: null,
    decidedAt: over.decidedAt ?? EARLIER,
    updatedAt: over.updatedAt ?? over.decidedAt ?? EARLIER,
    ...over,
  };
}

function ctx(over: Partial<DispatchContext> = {}): DispatchContext {
  return {
    world: { takenAt: NOW, pullRequests: [], issues: [issue()] },
    tasks: [],
    agents: [],
    openEscalations: [],
    queuedJobs: [],
    recentDecisions: spentPlannerAttempts(12),
    agentHeadroom: 3,
    ...over,
  };
}

function appraiser(): RuleDispatcher {
  return new RuleDispatcher();
}

function origins(actions: { type: string; originRef?: string | null }[]): string[] {
  return actions.filter((a) => a.type.startsWith('dispatch_')).map((a) => a.originRef ?? '');
}

function spentCap(origin: string, branch: string): Decision[] {
  return [1, 2, 3].map((i) => ({
    id: `d${i}`,
    cycleId: `c${i}`,
    action: { type: 'dispatch_code_agent', branch, title: 'x', prompt: 'x', originRef: origin, reason: 'x' },
    outcome: 'executed',
    rule: 'issue-appraisal',
    admission: null,
    detail: '',
    createdAt: '2026-07-27T00:00:00.000Z',
  })) as Decision[];
}

test('a fresh issue is appraised before anything is dispatched against it', async () => {
  const { actions } = await appraiser().decide(ctx());

  assert.deepEqual(origins(actions), ['issue:12:appraisal'], 'the appraisal replaces the funnel for this cycle');
  const dispatch = actions.find((a) => a.type === 'dispatch_code_agent') as {
    branch: string;
    base?: string;
    rule: string;
    originTitle?: string | null;
    originSummary?: string | null;
  };
  assert.equal(
    dispatch.branch,
    'appraisal/issue/12',
    'its own namespace — git cannot put issue/12/appraisal beside issue/12',
  );
  assert.equal(dispatch.base, 'main', 'cut from the default branch: the goal is judged against the repo as it stands');
  assert.equal(dispatch.rule, 'issue-appraisal');
  assert.equal(dispatch.originTitle, 'Make it better');
  assert.equal(dispatch.originSummary, 'the thing should be better');
});

test('there is no flag to turn it off — a fresh issue is appraised before the planner sees it', async () => {
  const { actions } = await new RuleDispatcher().decide(ctx({ recentDecisions: [] }));
  assert.deepEqual(origins(actions), ['issue:12:appraisal'], 'unconditional, and it runs in front of the funnel');
});

test('the appraisal never shares an issue with work or a planner escalation', async () => {
  const { actions } = await appraiser().decide(ctx());
  const dispatched = origins(actions).filter((o) => o.startsWith('issue:12'));
  assert.equal(dispatched.length, 1, 'one agent on the issue, not two');
  assert.ok(!dispatched.includes('issue:12'), 'answering the question by ignoring it is the failure');
  assert.ok(!actions.some((a) => a.type === 'escalate_to_human'), 'a spent planner is not raised past the appraisal');
});

test('the planner is suppressed too — decomposing an unanswerable question is the point of this rule', async () => {
  const d = new RuleDispatcher();
  const { actions } = await d.decide(ctx());
  assert.deepEqual(origins(actions), ['issue:12:appraisal'], 'ranked ahead of the planner, and standing it down');
});

test('an issue that has already had work is the assessor’s, not the appraisal’s', async () => {
  const { actions } = await appraiser().decide(ctx({ tasks: [task()] }));
  assert.ok(!origins(actions).includes('issue:12:appraisal'), 'the goal is not the open question any more');
});

test('an issue that already has a plan is past this gate', async () => {
  const plan = (status: Plan['status']): Plan => ({
    id: 'pl1',
    originRef: 'issue:12',
    title: 'Split it',
    status,
    reason: 'because',
    diagnosis: null,
    approach: null,
    risks: null,
    outOfScope: null,
    alternatives: null,
    openQuestions: null,
    verification: null,
    evidence: [],
    document: null,
    watchHint: null,
    conflicts: null,
    featureReview: null,
    featureCheck: null,
    statusCommentRef: null,
    createdAt: NOW,
    updatedAt: NOW,
  });
  for (const status of ['planning', 'awaiting_approval', 'active', 'complete'] as const) {
    const { actions } = await appraiser().decide(ctx({ plans: [plan(status)] }));
    assert.ok(!origins(actions).includes('issue:12:appraisal'), `a ${status} plan means the funnel has read this`);
  }
});

test('anything live under the issue stands the appraisal down', async () => {
  for (const live of ['issue:12', 'issue:12:appraisal', 'issue:12:plan']) {
    const { actions } = await appraiser().decide(ctx({ tasks: [task({ originRef: live, status: 'running' })] }));
    assert.ok(!origins(actions).includes('issue:12:appraisal'), `${live} is in flight`);
  }
});

test('a running appraiser keeps standing the planner down, cycle after cycle', async () => {
  const { actions } = await new RuleDispatcher().decide(
    ctx({
      recentDecisions: [],
      tasks: [task({ originRef: 'issue:12:appraisal', branch: 'appraisal/issue/12', status: 'running' })],
    }),
  );

  assert.deepEqual(origins(actions), [], 'the suppression is the appraisal in flight, not the pulse that proposed it');
});

test('the watch gate applies — an untagged issue is never appraised', async () => {
  const d = new RuleDispatcher({ pickup: { watchLabel: 'agent-ready' } });

  const unwatched = await d.decide(ctx());
  assert.deepEqual(origins(unwatched.actions), [], 'the appraisal never filters a backlog nobody opted in');

  const watched = await d.decide(
    ctx({ world: { takenAt: NOW, pullRequests: [], issues: [issue({ labels: ['agent-ready'] })] } }),
  );
  assert.deepEqual(origins(watched.actions), ['issue:12:appraisal']);
});

test('an issue already judged against this exact text is not re-appraised', async () => {
  for (const verdict of ['workable', 'unclear'] as const) {
    const { actions } = await appraiser().decide(ctx({ appraisals: [appraisal({ verdict })] }));
    assert.ok(
      !origins(actions).includes('issue:12:appraisal'),
      `${verdict} is an answer; asking again is the duplicate`,
    );
  }
});

test('a spent attempt cap returns the issue to the funnel, with no escalation', async () => {
  const { actions } = await appraiser().decide(
    ctx({ recentDecisions: spentCap('issue:12:appraisal', 'appraisal/issue/12') }),
  );
  assert.deepEqual(origins(actions), ['issue:12:plan'], 'the issue falls through into the funnel');
  assert.ok(
    !actions.some((a) => a.type === 'escalate_to_human'),
    'no escalation: an appraisal that did not happen tells a human nothing they cannot see on the issue',
  );
});

test('an appraiser that writes no verdict holds nothing — silence is not a refusal', () => {
  assert.equal(appraisalHold(null, issue()), null);
});

test('a cooling appraiser still suppresses the funnel for that cycle, and stays visible', async () => {
  const recent: Decision[] = [
    {
      id: 'd1',
      cycleId: 'c1',
      action: {
        type: 'dispatch_code_agent',
        branch: 'appraisal/issue/12',
        title: 'Appraise issue #12',
        prompt: 'x',
        originRef: 'issue:12:appraisal',
        reason: 'appraising',
      },
      outcome: 'executed',
      rule: 'issue-appraisal',
      admission: null,
      detail: '',
      createdAt: '2026-07-28T11:55:00.000Z',
    },
  ];
  const { actions, upcoming } = await appraiser().decide(ctx({ recentDecisions: recent }));
  assert.deepEqual(origins(actions), [], 'cooling, so nothing is dispatched');
  assert.equal(
    upcoming?.find((i) => i.origin === 'issue:12:appraisal')?.status,
    'cooldown',
    'visible, not silently gone',
  );
});

test('an unclear verdict holds the issue out of planning and its escalation alike', async () => {
  const d = new RuleDispatcher();
  const { actions } = await d.decide(ctx({ appraisals: [appraisal()] }));
  assert.deepEqual(origins(actions), [], 'no work, no planner, and not re-asked either');
  assert.ok(!actions.some((a) => a.type === 'escalate_to_human'), 'the held goal is not escalated as unplannable');
});

test('a workable verdict releases the issue into the funnel and holds nothing', async () => {
  const { actions } = await appraiser().decide(
    ctx({ appraisals: [appraisal({ verdict: 'workable' })], recentDecisions: [] }),
  );
  assert.deepEqual(
    origins(actions),
    ['issue:12:plan'],
    'saying yes schedules nothing itself — it un-blocks the funnel',
  );
  assert.equal(appraisalHold(appraisal({ verdict: 'workable' }), issue()), null);
});

test('editing the ticket ends the hold, with no event to have witnessed', async () => {
  const edited = issue({ body: 'the p99 of /search should be under 200ms, measured by the existing bench' });
  assert.equal(appraisalHold(appraisal(), edited), null);
  assert.equal(isAppraised(appraisal(), edited), false, 'and it is appraised again rather than merely released');

  const { actions } = await appraiser().decide(
    ctx({ world: { takenAt: NOW, pullRequests: [], issues: [edited] }, appraisals: [appraisal()] }),
  );
  assert.deepEqual(origins(actions), ['issue:12:appraisal'], 'the edit re-opens the question, on the next pulse');
});

test('an appraisal of its own is not "work has started" — a crashed appraiser is retryable', () => {
  assert.equal(hasWorkStarted(12, [task({ originRef: 'issue:12:appraisal' })]), false);
  assert.equal(hasWorkStarted(12, [task({ originRef: 'issue:12' })]), true);
  assert.equal(hasWorkStarted(12, [task({ originRef: 'issue:12:assess' })]), true, 'downstream evidence work happened');
});

test('the title counts as much as the body, and moving words between them is a change', () => {
  const a = goalFingerprint('Make it', ' better');
  const b = goalFingerprint('Make it better', '');
  assert.notEqual(a, b, 'a separator concatenation could produce would make an edit invisible');
});

test('nothing but the ticket changing ends the hold — a link, a reopen or a reply is not an answer', () => {
  const held = appraisal();
  assert.ok(appraisalHold(held, issue()), 'stands on the unedited ticket');
  assert.ok(appraisalHold(held, issue({ linkedPrNumber: 41 })), 'a link answers nothing about the goal');
  assert.equal(appraisalHold(held, issue({ body: 'p99 of /search under 200ms' })), null, 'the rewrite ends it');
});

test('there is no timer arm — a verdict the world has not moved on still stands', () => {
  const ancient = appraisal({ decidedAt: '2020-01-01T00:00:00.000Z', updatedAt: '2020-01-01T00:00:00.000Z' });
  assert.ok(appraisalHold(ancient, issue()), 'age alone is not an answer, so it must not re-ask the question');
});

function pickupCtx(over: Partial<Parameters<typeof issuePickupStatus>[1]> = {}) {
  return {
    policy: { priorityLabels: {}, defaultPriority: 0, investigateLabel: 'investigate' },
    cooldown: DEFAULT_COOLDOWN,
    now: NOW,
    tasks: [],
    recentDecisions: spentPlannerAttempts(12),
    openPrs: [],
    headroom: 3,
    paused: false,
    ...over,
  };
}

test('the chip reports the hold, and leaves the appraiser’s words to the row', () => {
  const status = issuePickupStatus(issue(), pickupCtx({ appraisals: [appraisal()] }));
  assert.equal(status.eligible, false);
  assert.equal(status.status, 'appraisal');
  assert.equal(status.reasons[0], 'the goal appraisal could not act on this goal');
  assert.doesNotMatch(status.reasons[0] ?? '', /Better how\?/, 'the verdict’s prose is not a reason');
  assert.match(appraisal().summary, /Better how\?/);
});

test('the chip reports the pending case too, so a waiting issue is not an idle fleet', () => {
  assert.equal(issuePickupStatus(issue(), pickupCtx()).reasons[0], 'awaiting a goal appraisal');
  const running = issuePickupStatus(
    issue(),
    pickupCtx({ tasks: [task({ originRef: 'issue:12:appraisal', status: 'running' })] }),
  );
  assert.equal(running.reasons[0], 'a goal appraisal is running');
});

test('the chip follows the funnel once the appraisal cap is spent — planning, then escalated', () => {
  const appraisalSpent = spentCap('issue:12:appraisal', 'appraisal/issue/12');
  const planning = issuePickupStatus(issue(), pickupCtx({ recentDecisions: appraisalSpent }));
  assert.equal(planning.status, 'planning', 'the spent appraisal hands the issue to the planner');
  assert.equal(planning.reasons[0], 'awaiting a planning agent');

  const escalated = issuePickupStatus(
    issue(),
    pickupCtx({ recentDecisions: [...spentPlannerAttempts(12), ...appraisalSpent] }),
  );
  assert.equal(escalated.status, 'escalated', 'a planner that wrote no plan is reported as raised, never as work');
  assert.equal(escalated.eligible, false);
});

test('an unwatched issue is reported as unwatched, never as awaiting an appraisal it will never get', () => {
  const status = issuePickupStatus(
    issue(),
    pickupCtx({
      policy: { priorityLabels: {}, defaultPriority: 0, investigateLabel: 'investigate', watchLabel: 'agent-ready' },
    }),
  );
  assert.equal(status.status, 'unwatched');
});

function build(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-appraisal-'));
  const config = loadConfig({
    auth: { enabled: false } as never,
    labelPrefix: '',
    dbPath: ':memory:',
    deskRoot: join(dir, 'desk'),
    worktreeRoot: join(dir, 'wt'),
    heartbeatIntervalMs: 999_999,
  });
  return buildSystem(config, {
    worktrees: new FakeWorktreeManager(),
    errorMirror: () => {},
  });
}

function spawnAgent(system: System, originRef: string, over: Partial<Task> = {}): Agent {
  const t = system.store.tasks.createTask({
    kind: 'code',
    title: `Work ${originRef}`,
    prompt: 'do it',
    branch: 'appraisal/issue/12',
    originRef,
    originTitle: issue().title,
    originSummary: issue().body,
    ...over,
  });
  return system.agents.spawn(t, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
}

async function callTool(system: System, agent: Agent, name: string, args: Record<string, unknown>) {
  const session = system.mcp.session(agent.id);
  assert.ok(session, 'a spawned agent has a live MCP credential');
  const result = (await session!.call(name, args)) as { content: { text: string }[]; isError?: boolean };
  return { isError: result.isError === true, text: result.content[0]?.text ?? '' };
}

test('appraise_issue is advertised under its name in the allow-list', () => {
  assert.ok(MCP_TOOL_NAMES.includes('appraise_issue'), 'a tool missing from names.ts connects but is never callable');
});

test('a verdict is attributed from the credential and fingerprinted off the text that was judged', async () => {
  const system = build();
  const agent = spawnAgent(system, 'issue:12:appraisal');
  const res = await callTool(system, agent, 'appraise_issue', {
    status: 'unclear',
    summary: 'Better how? Name the measure and I can start.',
    missing: ['Better by what measure?', ' ', 'Which page?'],
  });
  assert.equal(res.isError, false);

  const stored = system.store.verdicts.getAppraisal('issue:12');
  assert.equal(stored?.by, 'appraiser');
  assert.equal(stored?.agentId, agent.id, 'attribution is structural — the tool takes no issue argument');
  assert.deepEqual(stored?.missing, ['Better by what measure?', 'Which page?'], 'the list is kept, blanks dropped');
  assert.equal(
    stored?.goalRef,
    goalFingerprint(issue().title, issue().body),
    'taken off the task, so an edit mid-run is not swallowed',
  );
  assert.match(res.text, /not closed|nothing is rejected/i, 'the agent must not believe it rejected the ticket');
  system.store.close?.();
});

test('a verdict cast against text the ticket no longer has holds nothing', async () => {
  const system = build();
  const agent = spawnAgent(system, 'issue:12:appraisal', { originSummary: 'the old wording' });
  await callTool(system, agent, 'appraise_issue', {
    status: 'unclear',
    summary: 'no measure here',
    missing: ['Which measure?'],
  });
  const stored = system.store.verdicts.getAppraisal('issue:12');
  assert.ok(stored);
  assert.equal(appraisalHold(stored, issue()), null);
  system.store.close?.();
});

test('an agent doing the work cannot appraise it, and is pointed at what it can do', async () => {
  const system = build();
  for (const origin of ['issue:12', 'issue:12:plan', 'issue:12:part:schema']) {
    const agent = spawnAgent(system, origin);
    const res = await callTool(system, agent, 'appraise_issue', {
      status: 'unclear',
      summary: 'I do not get it',
      missing: ['What?'],
    });
    assert.equal(res.isError, true, `${origin} has answered the question by starting`);
  }
  const refusal = appraiserOrigin('issue:12');
  assert.equal(refusal.ok, false);
  assert.match(refusal.ok ? '' : refusal.error, /escalate/, 'an agent in the work is sent to a human, not to a park');
  assert.equal(system.store.verdicts.getAppraisal('issue:12'), null, 'and nothing is written');
  system.store.close?.();
});

test('the assessor and the appraiser are pointed at each other’s tools, not silently scoped', async () => {
  const system = build();
  const appraising = spawnAgent(system, 'issue:12:appraisal');
  const assess = await callTool(system, appraising, 'assess_issue', { status: 'delivered', summary: 'x' });
  assert.equal(assess.isError, true);
  assert.match(assess.text, /appraise_issue/);

  const work = await callTool(system, appraising, 'conclude_work', { status: 'done', note: 'x' });
  assert.equal(work.isError, true);
  assert.match(work.text, /appraise_issue/);
  system.store.close?.();
});

test('a rejected appraisal writes nothing', async () => {
  const system = build();
  const agent = spawnAgent(system, 'issue:12:appraisal');
  const call = (args: Record<string, unknown>) => callTool(system, agent, 'appraise_issue', args);
  assert.equal((await call({ status: 'unclear', summary: ' ', missing: ['x'] })).isError, true);
  assert.equal((await call({ status: 'vague', summary: 'x' })).isError, true);
  const bare = await call({ status: 'unclear', summary: 'too vague' });
  assert.equal(bare.isError, true);
  assert.match(bare.text, /missing is required/);
  assert.equal((await call({ status: 'unclear', summary: 'x', missing: [] })).isError, true);
  assert.equal(system.store.verdicts.getAppraisal('issue:12'), null);
  const ok = await call({ status: 'workable', summary: 'make search faster', missing: ['stray'] });
  assert.equal(ok.isError, false);
  assert.deepEqual(system.store.verdicts.getAppraisal('issue:12')?.missing, []);
  system.store.close?.();
});

test('the appraiser names the kind of work, and an unknown kind writes nothing', async () => {
  const system = build();
  const agent = spawnAgent(system, 'issue:12:appraisal');
  const call = (args: Record<string, unknown>) => callTool(system, agent, 'appraise_issue', args);
  const wrong = await call({ status: 'workable', summary: 'make search faster', kind: 'chore' });
  assert.equal(wrong.isError, true);
  assert.match(wrong.text, /tech_debt/, 'the refusal lists the kinds');
  assert.equal(system.store.verdicts.getAppraisal('issue:12'), null);
  assert.equal((await call({ status: 'workable', summary: 'make search faster', kind: 'tech_debt' })).isError, false);
  assert.equal(system.store.verdicts.getAppraisal('issue:12')?.kind, 'tech_debt');
  assert.equal((await call({ status: 'workable', summary: 'make search faster' })).isError, false);
  assert.equal(system.store.verdicts.getAppraisal('issue:12')?.kind, 'tech_debt', 'a verdict with no kind keeps it');
  system.store.close?.();
});

test('an operator verdict keeps the appraiser’s kind', () => {
  const system = build();
  const base = { originRef: 'issue:12', summary: 'a', goalRef: 'aaaa' };
  system.store.verdicts.recordAppraisal({ ...base, verdict: 'unclear', by: 'appraiser', kind: 'bug' });
  system.store.verdicts.recordAppraisal({ ...base, verdict: 'workable', by: 'operator' });
  assert.equal(system.store.verdicts.getAppraisal('issue:12')?.kind, 'bug');
  system.store.close?.();
});

test('a re-appraisal keeps the instant the first verdict was cast', () => {
  const system = build();
  const first = system.store.verdicts.recordAppraisal({
    originRef: 'issue:12',
    verdict: 'unclear',
    summary: 'a',
    goalRef: 'aaaa',
    by: 'appraiser',
  });
  const second = system.store.verdicts.recordAppraisal({
    originRef: 'issue:12',
    verdict: 'unclear',
    summary: 'b',
    goalRef: 'aaaa',
    by: 'appraiser',
  });
  assert.equal(second.decidedAt, first.decidedAt, 'the row dates the first judgement, however often it is re-cast');
  assert.equal(system.store.verdicts.listAppraisals().length, 1, 'one row per issue — a standing verdict is a lookup');
  assert.equal(system.store.verdicts.clearAppraisal('issue:12'), true);
  assert.equal(
    system.store.verdicts.getAppraisal('issue:12'),
    null,
    'and "not appraised" has exactly one representation',
  );
  system.store.close?.();
});

test('a verdict about new text gets a new comment rather than overwriting the old question', () => {
  const system = build();
  system.store.verdicts.recordAppraisal({
    originRef: 'issue:12',
    verdict: 'unclear',
    summary: 'a',
    goalRef: 'aaaa',
    by: 'appraiser',
  });
  system.store.verdicts.setAppraisalComment('issue:12', 'c_1');
  assert.equal(system.store.verdicts.getAppraisal('issue:12')?.commentRef, 'c_1');

  const same = system.store.verdicts.recordAppraisal({
    originRef: 'issue:12',
    verdict: 'unclear',
    summary: 'a, restated',
    goalRef: 'aaaa',
    by: 'appraiser',
  });
  assert.equal(same.commentRef, 'c_1', 'the same question, edited in place');

  const fresh = system.store.verdicts.recordAppraisal({
    originRef: 'issue:12',
    verdict: 'unclear',
    summary: 'now a different question',
    goalRef: 'bbbb',
    by: 'appraiser',
  });
  assert.equal(fresh.commentRef, null);
  system.store.close?.();
});

function commentSink(): { sink: ActionSink; writes: { number: number; body: string; commentRef?: string | null }[] } {
  const writes: { number: number; body: string; commentRef?: string | null }[] = [];
  const sink = {
    upsertIssueComment: async (input: { number: number; body: string; commentRef?: string | null }) => {
      writes.push(input);
      return { ok: true as const, ref: 'c_1' };
    },
  } as unknown as ActionSink;
  return { sink, writes };
}

function world(over: Partial<Issue> = {}): WorldSnapshot {
  return { takenAt: NOW, pullRequests: [], issues: [issue(over)] };
}

test('a refused goal asks its question on the ticket, once, and edits it thereafter', async () => {
  const system = build();
  const { sink, writes } = commentSink();
  const desk = new AppraisalDesk({ store: system.store, sink });
  system.store.verdicts.recordAppraisal({
    originRef: 'issue:12',
    verdict: 'unclear',
    summary: 'Better how? Name the measure.',
    missing: ['Better by what measure — a number, or a behaviour someone could check?', 'Which page is this about?'],
    goalRef: goalFingerprint(issue().title, issue().body),
    by: 'appraiser',
  });

  await desk.announce(world());
  assert.equal(writes.length, 1, 'the question is asked');
  assert.equal(writes[0]?.commentRef, null, 'the first write creates it');
  const body = writes[0]?.body ?? '';
  assert.match(body, /Name the measure/);
  assert.match(body, /- \[ \] Better by what measure/, 'the list is a checklist the author works through');
  assert.match(body, /- \[ \] Which page is this about\?/);
  assert.match(body, /edit this item/i, 'the fix is named: the ticket, not a reply');
  assert.match(body, /Replies here are not read/, 'and the thing that does not work is named too');
  assert.match(body, /\/lubbdubb:clarify 12/, 'with a way to get help doing it');
  assert.match(body, /Nothing has been rejected/, 'a question, not a refusal');
  assert.equal(
    system.store.verdicts.getAppraisal('issue:12')?.commentRef,
    'c_1',
    'and the ref is kept, so the next write edits',
  );

  await desk.announce(world());
  assert.equal(writes.length, 1, 'nothing changed, so nothing is said again — the thread is not a stream');
  system.store.close?.();
});

test('a hold that ended is retracted on the thread, not left standing', async () => {
  const system = build();
  const { sink, writes } = commentSink();
  const desk = new AppraisalDesk({ store: system.store, sink });
  system.store.verdicts.recordAppraisal({
    originRef: 'issue:12',
    verdict: 'unclear',
    summary: 'no measure here',
    goalRef: goalFingerprint(issue().title, issue().body),
    by: 'appraiser',
  });
  await desk.announce(world());

  await desk.announce(world({ body: 'p99 of /search under 200ms' }));
  assert.equal(writes.length, 2);
  assert.match(writes[1]?.body ?? '', /No longer waiting/, 'leaving the question up makes people distrust a bot');
  assert.equal(writes[1]?.commentRef, 'c_1', 'edited in place');
  system.store.close?.();
});

test('nothing is said for a workable verdict', async () => {
  const system = build();
  const { sink, writes } = commentSink();
  system.store.verdicts.recordAppraisal({
    originRef: 'issue:12',
    verdict: 'workable',
    summary: 'make the search endpoint faster',
    goalRef: goalFingerprint(issue().title, issue().body),
    by: 'appraiser',
  });
  await new AppraisalDesk({ store: system.store, sink }).announce(world());
  assert.deepEqual(writes, [], 'a yes is not news for the ticket');
  system.store.close?.();
});

test('the comment body is pure, and a multi-line summary stays inside its quote', () => {
  const body = renderAppraisalComment(appraisal({ summary: 'line one\nline two' }), true);
  assert.match(body, /<!-- lubbdubb:appraisal -->/, 'identified as the harness’s, for anyone reading cold');
  assert.match(body, /> line one\n> line two/);
});

test('an operator verdict is a first-class one, and clearing it is a delete', () => {
  const system = build();
  const i = issue();
  system.store.verdicts.recordAppraisal({
    originRef: 'issue:12',
    verdict: 'unclear',
    summary: 'I want the reporter to say what they mean',
    goalRef: goalFingerprint(i.title, i.body),
    by: 'operator',
  });
  const held = appraisalHold(system.store.verdicts.getAppraisal('issue:12'), i);
  assert.match(held ?? '', /^you could not act on this goal/, 'attributed to the operator, not to an agent');

  system.store.verdicts.recordAppraisal({
    originRef: 'issue:12',
    verdict: 'workable',
    summary: 'work it anyway',
    goalRef: goalFingerprint(i.title, i.body),
    by: 'operator',
  });
  assert.equal(
    appraisalHold(system.store.verdicts.getAppraisal('issue:12'), i),
    null,
    'the override releases it with no clearing step',
  );
  system.store.close?.();
});

test('/api/state ships the verdict beside the pickup reason, not inside it', async () => {
  const { buildStateSnapshot } = await import('../src/server/stateSnapshot.js');
  const system = build();
  system.connector.inject({
    kind: 'new_issue',
    number: 12,
    title: 'Make it better',
    body: 'the thing should be better',
  });
  system.store.world.setWorldBaseline(await system.connector.getState());

  const untouched = buildStateSnapshot(system);
  assert.equal(untouched.world.issues.find((i) => i.number === 12)!.appraisal, null);

  const i = untouched.world.issues.find((x) => x.number === 12)!;
  system.store.verdicts.recordAppraisal({
    originRef: 'issue:12',
    verdict: 'unclear',
    summary: 'Name one behaviour that is wrong today.',
    goalRef: goalFingerprint(i.title, i.body),
    by: 'appraiser',
  });
  const refused = buildStateSnapshot(system);
  const shipped = refused.world.issues.find((x) => x.number === 12)!.appraisal!;
  assert.equal(shipped.verdict, 'unclear');
  assert.equal(shipped.summary, 'Name one behaviour that is wrong today.');
  assert.equal(shipped.by, 'appraiser');
  assert.equal('goalRef' in shipped, false);
  system.store.close?.();
});

test('a re-cast refusal on the unedited ticket still holds, whatever happened around it', () => {
  let clock = Date.parse('2026-08-01T00:00:00.000Z');
  const s = new Store(':memory:', () => new Date(clock).toISOString());
  const goal = issue();
  const write = (summary: string): IssueAppraisal =>
    s.verdicts.recordAppraisal({
      originRef: 'issue:12',
      verdict: 'unclear',
      summary,
      missing: ['Better by what measure?'],
      goalRef: goalFingerprint(goal.title, goal.body),
      by: 'appraiser',
    });
  const held = (): string | null => appraisalHold(s.verdicts.getAppraisal('issue:12'), goal);

  const first = write('Better how? There is no measure here.');
  assert.ok(held());

  clock += 60 * 60_000;
  s.world.recordWorldEvents([{ kind: 'issue_linked', ref: 'issue:12', summary: 'Issue #12 linked to PR #41' }]);
  assert.ok(held(), 'a link is not an answer');

  clock += 60 * 60_000;
  const second = write('Still no measure I could tell "done" by.');
  assert.equal(second.decidedAt, first.decidedAt, 'the row still dates the first judgement');
  assert.ok(second.updatedAt > first.updatedAt);
  assert.deepEqual(
    s.verdicts.getAppraisal('issue:12')?.missing,
    ['Better by what measure?'],
    'the list round-trips the store',
  );
  assert.ok(held());

  assert.equal(appraisalHold(s.verdicts.getAppraisal('issue:12'), { ...goal, body: 'p99 under 200ms' }), null);
  s.close();
});
