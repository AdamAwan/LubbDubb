import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AppState, Escalation, HumanTask, OrphanedWork, PlanPart, PlanPartView } from '../web/src/types.js';
import { askRows } from './support/asks.js';
import { partHolding } from '../src/asks/inboxAsks.js';
import type { NeedGroup, NeedKind, NeedRow } from '../web/src/view/needsYou.js';

const { buildFixtureState } = await import('./support/cockpitFixtures.js');

function part(over: Partial<PlanPart>): PlanPartView {
  return {
    id: 'p:a',
    planId: 'p',
    slug: 'a',
    seq: 1,
    title: 'A',
    scope: 'src/a.ts',
    rationale: null,
    acceptance: null,
    touches: [],
    acceptanceMet: [],
    depth: 0,
    acceptanceCriteria: [],
    outsideScope: [],
    size: null,
    expectedKind: null,
    outcomeKind: null,
    outcomeRef: null,
    outcomeSummary: null,
    dependsOn: [],
    branch: null,
    prNumber: null,
    status: 'ready',
    blockedReason: null,
    blockedBy: null,
    taskId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

function escalation(over: Partial<Escalation>): Escalation {
  return {
    id: 'e1',
    type: 'answer_question',
    status: 'open',
    prompt: 'Which store?',
    context: {},
    agentId: null,
    taskId: null,
    response: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    answeredAt: null,
    ...over,
  };
}

function task(over: Partial<HumanTask>): HumanTask {
  return {
    id: 't1',
    title: 'Provision creds',
    detail: null,
    whyYou: null,
    blocking: null,
    originRef: 'issue:142',
    partId: null,
    kind: 'ask',
    agentId: null,
    taskId: null,
    status: 'open',
    resolution: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    resolvedAt: null,
    dismissedAt: null,
    ...over,
  };
}

function orphan(over: Partial<OrphanedWork> = {}): OrphanedWork {
  return {
    taskId: 't9',
    agentId: null,
    title: 'Orphaned run',
    kind: 'code',
    originRef: null,
    branch: null,
    cwd: null,
    died: 'crashed',
    waitingReason: null,
    note: null,
    startedAt: '2026-01-01T00:00:00.000Z',
    detectedAt: null,
    restorable: false,
    restoreBlocked: null,
    ...over,
  };
}

function stateWith(over: Partial<AppState>): AppState {
  const base = buildFixtureState();
  const world = {
    ...base.world,
    issues: base.world.issues.map((i) => ({ ...i, appraisal: null })),
    pullRequests: unassignedPrs(base),
  };
  // The fixtures carry one undescribed part, so the rail has a `describe` row. These tests each
  // build the ask they are about and assert the whole list, so the baseline clears it alongside
  // the appraisals and the reviewer assignments.
  return { ...base, world, build: currentBuild(base), undescribedParts: [], ...over };
}

function currentBuild(base: AppState): AppState['build'] {
  return {
    ...base.build,
    state: 'current',
    label: 'current',
    upgradable: false,
    blocked: 'this build is current — there is nothing to take',
    standing: { ...base.build.standing, behind: 0, commits: [], upstream: base.build.standing.head },
    project: base.build.project === null ? null : { ...base.build.project, behind: 0, commits: [] },
    projectPull: { can: false, blocked: 'the project checkout is up to date — there is nothing to pull' },
  };
}

function unassignedPrs(state: AppState): AppState['world']['pullRequests'] {
  return state.world.pullRequests.filter((pr) => pr.attention.assignedToYou === undefined);
}

test('partHolding counts live direct dependents and ignores retired ones', () => {
  const parts = [
    part({ id: 'p:a', slug: 'a' }),
    part({ id: 'p:b', slug: 'b', dependsOn: ['a'] }),
    part({ id: 'p:c', slug: 'c', dependsOn: ['a'], status: 'retired' }),
    part({ id: 'q:d', planId: 'q', slug: 'd', dependsOn: ['a'] }),
  ];
  assert.equal(partHolding('p', 'a', parts), 1);
});

test('a parked agent and a bench task land in different groups', () => {
  const rows: NeedRow[] = askRows(
    stateWith({
      escalations: [escalation({ id: 'e1', agentId: 'a1' })],
      humanTasks: [task({ id: 't1' })],
      proposals: [],
      recovery: [],
    }),
  );
  const kindsAndGroups: Array<[NeedKind, NeedGroup]> = rows.map((r) => [r.kind, r.group]);

  assert.deepEqual(kindsAndGroups, [
    ['escalation', 'blocking'],
    ['bench', 'yours'],
  ]);
});

test('recovery sorts above everything, because no pulse runs while it is up', () => {
  const rows = askRows(
    stateWith({
      escalations: [escalation({ id: 'e1', agentId: 'a1' })],
      humanTasks: [],
      proposals: [],
      recovery: [orphan()],
    }),
  );

  assert.equal(rows[0]?.kind, 'recovery');
  assert.equal(rows[0]?.goalRef, null);
});

test('an ask opens its goal when that goal has a page, and the ask panel when it does not', () => {
  const state = buildFixtureState();
  const known = state.world.issues[0];
  assert.ok(known, 'the fixtures must carry an issue');

  const rows = askRows(
    stateWith({
      ...state,
      escalations: [
        escalation({ id: 'on-goal', agentId: 'a1', context: { originRef: `issue:${known.number}` } }),
        escalation({ id: 'on-pr', agentId: 'a2', context: { originRef: 'pr:9999' } }),
        escalation({ id: 'on-ghost', agentId: 'a3', context: { originRef: 'issue:99999' } }),
      ],
      humanTasks: [],
      proposals: [],
      recovery: [],
      tasks: [],
    }),
  );
  const opens = new Map(rows.map((r) => [r.id, r.opens]));

  assert.equal(opens.get('on-goal'), 'goal');
  assert.equal(opens.get('on-pr'), 'ask');
  assert.equal(opens.get('on-ghost'), 'ask');
  assert.equal(rows.find((r) => r.id === 'on-ghost')?.goalRef, 'issue:99999');
  assert.equal(rows.find((r) => r.id === 'on-pr')?.originRef, 'pr:9999');
});

test('an ask raised on a pull request opens the goal that pull request belongs to', () => {
  const state = buildFixtureState();
  const linked = state.world.issues.find((i) => i.linkedPrNumber !== null);
  assert.ok(linked?.linkedPrNumber, 'the fixtures must carry an issue with a linked pull request');

  const rows = askRows(
    stateWith({
      ...state,
      escalations: [escalation({ id: 'on-pr', agentId: 'a1', context: { originRef: `pr:${linked.linkedPrNumber}` } })],
      humanTasks: [],
      proposals: [],
      recovery: [],
      tasks: [],
    }),
  );

  const row = rows.find((r) => r.id === 'on-pr');
  assert.equal(row?.goalRef, `issue:${linked.number}`, 'the ask is read on the goal its pull request delivers');
  assert.equal(row?.opens, 'goal');
  assert.equal(row?.originRef, `pr:${linked.linkedPrNumber}`);
});

test('a permission request is its own kind, not a plain escalation', () => {
  const rows = askRows(
    stateWith({
      escalations: [
        escalation({
          id: 'e1',
          agentId: 'a1',
          context: { permission: { toolName: 'Bash', summary: 'rm -rf build' } },
        }),
      ],
      humanTasks: [],
      proposals: [],
      recovery: [],
    }),
  );

  assert.equal(rows[0]?.kind, 'permission');
});

test('within a group the row holding more work sorts first', () => {
  const parts = [
    part({ id: 'p:a', slug: 'a' }),
    part({ id: 'p:b', slug: 'b', dependsOn: ['a'] }),
    part({ id: 'p:c', slug: 'c', dependsOn: ['a'] }),
    part({ id: 'p:z', slug: 'z' }),
  ];
  const rows = askRows(
    stateWith({
      planParts: parts,
      escalations: [],
      proposals: [],
      recovery: [],
      humanTasks: [
        task({ id: 'holds-none', partId: 'p:z', title: 'Holds nothing' }),
        task({ id: 'holds-two', partId: 'p:a', title: 'Holds two' }),
      ],
    }),
  );

  assert.deepEqual(
    rows.map((r) => r.id),
    ['holds-two', 'holds-none'],
  );
  assert.equal(rows[0]?.holding, 2);
  assert.equal(rows[1]?.holding, 0);
});

test('the view model exposes the queue and the selected goal together', async () => {
  const { buildViewModel } = await import('../web/src/view/viewModel.js');
  const state = buildFixtureState();
  const ref = `issue:${state.world.issues[0]!.number}`;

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
    selectedGoal: ref,
    consolePanel: null,
    tab: 'home',
  });

  assert.equal(view.selectedGoal, ref);
  assert.equal(view.goalPage?.issue.number, state.world.issues[0]!.number);
  assert.deepEqual(view.needsYou, view.goalPage ? view.needsYou : []);
  assert.ok(Array.isArray(view.needsYou));
});

test('no selected goal means no goal page', async () => {
  const { buildViewModel } = await import('../web/src/view/viewModel.js');
  const state = buildFixtureState();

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
    tab: 'home',
  });

  assert.equal(view.goalPage, null);
});

test('an unanswered profile proposal is a row, and an answered one is not', () => {
  const base = buildFixtureState();
  const goal = base.world.issues[0]!;
  const proposed = (over: { awaiting: boolean }) =>
    stateWith({
      escalations: [],
      humanTasks: [],
      proposals: [],
      recovery: [],
      world: {
        ...base.world,
        pullRequests: unassignedPrs(base),
        issues: base.world.issues.map((i) =>
          i.number === goal.number
            ? {
                ...i,
                appraisal: {
                  verdict: 'workable' as const,
                  summary: 'Three subsystems and an auth guard between them.',
                  missing: [],
                  by: 'appraiser' as const,
                  decidedAt: '2026-01-01T00:00:00.000Z',
                  commentRef: null,
                  proposedProfile: 'deep',
                  awaitingProfileAnswer: over.awaiting,
                  placement: [],
                  parentSettledAt: null,
                  areaPathUnset: false,
                },
              }
            : { ...i, appraisal: null },
        ),
      },
    });

  const rows = askRows(proposed({ awaiting: true }));
  assert.deepEqual(
    rows.map((r) => [r.kind, r.group, r.goalRef]),
    [['profile', 'yours', `issue:${goal.number}`]],
  );
  assert.equal(rows[0]?.opens, 'goal');
  assert.equal(rows[0]?.holding, 0, 'the gate stops the goal before there is a plan to hold parts');
  assert.equal(rows[0]?.agentId, null, 'the appraiser that proposed it is gone, not parked');
  assert.ok(rows[0]?.title.includes('deep'), 'the row names the profile it is asking about');

  assert.deepEqual(askRows(proposed({ awaiting: false })), [], 'a settled proposal asks nothing');
});

test('a goal the appraisal refused is a row, and an unwatched or workable one is not', () => {
  const base = buildFixtureState();
  const goal = base.world.issues[0]!;
  const watchLabel = base.config.watchLabel;
  assert.ok(watchLabel, 'the fixture config must name a watch tag for this to be a filter at all');

  const held = (over: { verdict: 'unclear' | 'workable'; watched: boolean }) =>
    stateWith({
      escalations: [],
      humanTasks: [],
      proposals: [],
      recovery: [],
      world: {
        ...base.world,
        pullRequests: unassignedPrs(base),
        issues: base.world.issues.map((i) =>
          i.number === goal.number
            ? {
                ...i,
                state: 'open' as const,
                labels: over.watched
                  ? [...new Set([...i.labels, watchLabel])]
                  : i.labels.filter((l) => l !== watchLabel),
                appraisal: {
                  verdict: over.verdict,
                  summary: 'The ticket names two systems and does not say which one is wrong.',
                  missing: [],
                  by: 'appraiser' as const,
                  decidedAt: '2026-02-02T00:00:00.000Z',
                  commentRef: null,
                  proposedProfile: null,
                  awaitingProfileAnswer: false,
                  placement: [],
                  parentSettledAt: null,
                  areaPathUnset: false,
                },
              }
            : { ...i, appraisal: null },
        ),
      },
    });

  const rows = askRows(held({ verdict: 'unclear', watched: true }));
  assert.deepEqual(
    rows.map((r) => [r.kind, r.group, r.goalRef]),
    [['intake', 'yours', `issue:${goal.number}`]],
  );
  assert.equal(rows[0]?.id, `intake:issue:${goal.number}`, 'the ask panel resolves this row by its id');
  assert.equal(rows[0]?.opens, 'goal');
  assert.equal(rows[0]?.holding, 0, 'the hold stops the goal before there is a plan to hold parts');
  assert.equal(rows[0]?.agentId, null, 'the appraiser that cast the verdict is gone, not parked');
  assert.equal(rows[0]?.raisedAt, '2026-02-02T00:00:00.000Z', 'the verdict is what was raised');

  assert.deepEqual(askRows(held({ verdict: 'workable', watched: true })), [], 'a workable goal holds nothing');
  assert.deepEqual(
    askRows(held({ verdict: 'unclear', watched: false })),
    [],
    'the drop outranks a verdict cast before it',
  );

  const asked = held({ verdict: 'unclear', watched: true });
  const card = escalation({
    id: 'sup',
    agentId: null,
    context: { originRef: `issue:${goal.number}`, supervisor: { goal: goal.number, kind: 'card' } },
  });
  assert.deepEqual(
    askRows({ ...asked, escalations: [card] }).map((r) => r.kind),
    ['escalation'],
    "the supervisor's open card carries the hold, so intake raises no second ask",
  );
});

test('each open placement question is its own row, and a settled one is gone', () => {
  const base = buildFixtureState();
  const goal = base.world.issues[0]!;
  const withAsks = (
    placement: { field: 'parent' | 'areaPath'; proposedParent: number | null; proposedAreaPath: string | null }[],
  ) =>
    stateWith({
      escalations: [],
      humanTasks: [],
      proposals: [],
      recovery: [],
      world: {
        ...base.world,
        pullRequests: unassignedPrs(base),
        issues: base.world.issues.map((i) =>
          i.number === goal.number
            ? {
                ...i,
                appraisal: {
                  verdict: 'workable' as const,
                  summary: 'Reconcile the statement totals.',
                  missing: [],
                  by: 'appraiser' as const,
                  decidedAt: '2026-01-01T00:00:00.000Z',
                  commentRef: null,
                  proposedProfile: null,
                  awaitingProfileAnswer: false,
                  placement,
                  parentSettledAt: null,
                  areaPathUnset: false,
                },
              }
            : { ...i, appraisal: null },
        ),
      },
    });

  const rows = askRows(
    withAsks([
      { field: 'parent', proposedParent: 345, proposedAreaPath: null },
      { field: 'areaPath', proposedParent: null, proposedAreaPath: 'Contoso\\Web' },
    ]),
  );
  assert.deepEqual(
    rows.map((r) => [r.kind, r.group, r.id]),
    [
      ['placement', 'yours', `placement:parent:issue:${goal.number}`],
      ['placement', 'yours', `placement:areaPath:issue:${goal.number}`],
    ],
  );
  assert.equal(rows[0]?.holding, 0, 'nothing is held: the work happens either way');
  assert.equal(rows[0]?.agentId, null);
  assert.ok(rows[0]?.title.includes('#345'), 'the row names what it is proposing, so it can be judged from the rail');
  assert.ok(rows[1]?.title.includes('Contoso'));

  assert.deepEqual(askRows(withAsks([])), [], 'the server stops shipping a question the moment it is settled');
});

function agentWithTask(state: AppState) {
  for (const agent of state.agents) {
    const t = state.tasks.find((x) => x.id === agent.taskId);
    if (t) return { agent, task: t };
  }
  throw new Error('the fixtures carry no agent with a task — this suite needs one');
}

test('a parked agent’s row says what that run is on, and never its id', () => {
  const fixture = buildFixtureState();
  const { agent, task: onIt } = agentWithTask(fixture);
  const rows = askRows({
    ...fixture,
    escalations: [escalation({ id: 'e1', agentId: agent.id })],
    humanTasks: [],
    proposals: [],
    recovery: [],
    parkedOnLimit: [],
  });

  assert.equal(rows[0]?.agentId, agent.id, 'the id stays on the row — it is what opens the drawer');
  assert.equal(rows[0]?.agentLabel, onIt.title, 'and the label is the work, which is what a surface draws');
  assert.notEqual(rows[0]?.agentLabel, agent.id);
});

test('a usage-limit park is named by the work it stopped', () => {
  const fixture = buildFixtureState();
  const { agent, task: onIt } = agentWithTask(fixture);
  const rows = askRows({
    ...fixture,
    escalations: [],
    humanTasks: [],
    proposals: [],
    recovery: [],
    parkedOnLimit: [agent.id],
  });

  const park = rows.find((r) => r.kind === 'limit');
  assert.equal(park?.agentLabel, onIt.title);
});

test('a title over more than one line is clamped to its first', () => {
  const fixture = buildFixtureState();
  const { agent, task: onIt } = agentWithTask(fixture);
  const rows = askRows({
    ...fixture,
    tasks: fixture.tasks.map((t) => (t.id === onIt.id ? { ...t, title: `${onIt.title}\nand a second paragraph` } : t)),
    escalations: [escalation({ id: 'e1', agentId: agent.id })],
    humanTasks: [],
    proposals: [],
    recovery: [],
    parkedOnLimit: [],
  });

  assert.equal(rows[0]?.agentLabel, onIt.title, 'a queue row is one line, and a title is free text');
});

test('an agent the snapshot no longer carries resolves to no label, not to its id', () => {
  const fixture = buildFixtureState();
  const rows = askRows({
    ...fixture,
    escalations: [escalation({ id: 'e1', agentId: 'agent_gone01234' })],
    humanTasks: [],
    proposals: [],
    recovery: [],
    parkedOnLimit: [],
  });

  assert.equal(rows[0]?.agentId, 'agent_gone01234');
  assert.equal(rows[0]?.agentLabel, null, 'null is what the rail words for itself — it never prints the id');
});

test('a burn notice names the spending run; every other human task carries neither id nor label', () => {
  const fixture = buildFixtureState();
  const { agent, task: onIt } = agentWithTask(fixture);
  const rows = askRows({
    ...fixture,
    escalations: [],
    proposals: [],
    recovery: [],
    parkedOnLimit: [],
    humanTasks: [
      task({ id: 'burn1', kind: 'burn', agentId: agent.id, title: 'This run has spent $40' }),
      task({ id: 'ask1', kind: 'ask', agentId: agent.id }),
    ],
  });

  assert.equal(rows.find((r) => r.id === 'burn1')?.agentLabel, onIt.title);
  assert.equal(
    rows.find((r) => r.id === 'ask1')?.agentLabel,
    null,
    'the agent that merely asked is not what the row is about',
  );
});

test('urgency ranks the queue, and a watch holding parts is not filed under "whenever"', () => {
  const fixture = buildFixtureState();
  const parts = [
    part({ id: 'p:a', slug: 'a', dependsOn: [] }),
    part({ id: 'p:b', slug: 'b', dependsOn: ['a'] }),
    part({ id: 'p:c', slug: 'c', dependsOn: ['a'] }),
  ];
  const rows = askRows({
    ...fixture,
    planParts: parts,
    escalations: [escalation({ id: 'e1' })],
    proposals: [],
    recovery: [],
    parkedOnLimit: [],
    humanTasks: [
      task({ id: 'watch1', kind: 'watch', partId: 'p:a' }),
      task({ id: 'watch2', kind: 'watch', partId: null }),
      task({ id: 'close1', kind: 'close_out', partId: null }),
    ],
  });

  const urgencyOf = (id: string): string | undefined => rows.find((r) => r.id === id)?.urgency;
  assert.equal(urgencyOf('e1'), 'now', 'an agent that cannot get past a question is answered first');
  assert.equal(urgencyOf('close1'), 'next', "the step after a delivery is the operator's, and holds nothing");
  assert.equal(urgencyOf('watch2'), 'later', 'a watch holding nothing is what the fold exists for');
  assert.equal(
    urgencyOf('watch1'),
    'now',
    'two parts are waiting behind it — held work outranks the kind it was raised as',
  );

  const order = rows.map((r) => r.urgency);
  assert.deepEqual(
    [...order].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)),
    order,
    'the rail renders array order, so the merge must already be in urgency order',
  );
});

const ORDER = ['now', 'next', 'later'];

test('a pull request nobody described is an ask of yours, and never a blocker', () => {
  const state = stateWith({
    escalations: [],
    humanTasks: [],
    proposals: [],
    recovery: [],
    planParts: [part({ slug: 'cursor', title: 'Read the cursor back', prNumber: 41 })],
    undescribedParts: [{ originRef: 'issue:142:part:cursor', prNumber: 41, openedAt: '2026-01-02T00:00:00.000Z' }],
  });

  const rows = askRows(state);
  const row = rows.find((r) => r.kind === 'describe');

  assert.ok(row, 'the ask is drawn');
  assert.equal(row.group, 'yours', 'nothing on the fleet is waiting on it');
  assert.equal(row.urgency, 'next');
  assert.equal(row.holding, 0);
  assert.equal(row.originRef, 'issue:142:part:cursor');
  assert.equal(row.goalRef, 'issue:142');
  assert.match(row.title, /#41/);
  assert.match(row.title, /Read the cursor back/);
  assert.equal(row.raisedAt, '2026-01-02T00:00:00.000Z', 'it is as old as the pull request, not as old as the part');
  /* The press lands on the page the field is on. The part's origin stays on the row
     because that is what the ask is about, and what the surfaces that mark the part
     read. → docs/spec/pull-request-descriptions.md#the-pull-requests-own-page-is-where-it-is-written */
  assert.equal(row.opens, 'pr', 'the description is written on the pull request\u2019s own page');
  assert.equal(row.prNumber, 41, 'and the press carries the number of that page');
});

test('the ask is the server\u2019s list, so a cockpit given none draws none', () => {
  const rows = askRows(
    stateWith({
      escalations: [],
      humanTasks: [],
      proposals: [],
      recovery: [],
      planParts: [part({ slug: 'cursor', prNumber: 41 })],
      undescribedParts: [],
    }),
  );

  assert.equal(
    rows.some((r) => r.kind === 'describe'),
    false,
  );
});

// → docs/spec/pull-request-descriptions.md#what-the-check-raises
test('a checked description raises an ask only when it found something, and gaps alone are a low-priority note', () => {
  const feedback = (versionId: string, prNumber: number, contradicted: number, gaps: number) => ({
    originRef: `issue:142:part:p${prNumber}`,
    prNumber,
    versionId,
    checkedAt: '2026-01-02T00:00:00.000Z',
    contradicted,
    gaps,
  });
  const rows = askRows(
    stateWith({
      escalations: [],
      humanTasks: [],
      proposals: [],
      recovery: [],
      descriptionFeedback: [feedback('desc_a', 41, 1, 2), feedback('desc_b', 42, 0, 1)],
    }),
  );

  const wrong = rows.find((r) => r.id === 'description:desc_a');
  assert.ok(wrong);
  assert.equal(wrong.kind, 'description_wrong');
  assert.equal(wrong.urgency, 'next', 'something untrue is worth fixing before review');
  assert.equal(wrong.group, 'yours');
  assert.equal(wrong.opens, 'pr');
  assert.equal(wrong.prNumber, 41);

  const note = rows.find((r) => r.id === 'description:desc_b');
  assert.ok(note);
  assert.equal(note.kind, 'description_note');
  assert.equal(note.urgency, 'later', 'a gap is a note, folded away with the rest');
});

test('an assign ask opens where its buttons are drawn, never the pull request page', () => {
  const base = stateWith({});
  const pullRequests = base.world.pullRequests.map((pr) => ({
    ...pr,
    assignAsk: [{ id: 'u1', name: 'Sam' }],
  }));
  const rows = askRows({ ...base, world: { ...base.world, pullRequests } }).filter((r) => r.kind === 'assign');
  assert.ok(rows.length > 0);
  assert.ok(
    rows.some((r) => r.goalRef !== null),
    'the fixtures have a pull request under a goal',
  );
  for (const row of rows) assert.equal(row.opens, row.goalRef === null ? 'ask' : 'goal', row.id);
});
