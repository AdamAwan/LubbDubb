import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allowance,
  askWait,
  countFindings,
  goalOverRank,
  mergeFindings,
  moduleBugs,
  rankFindings,
  reviewKind,
  shippedNotHolding,
  unreachableTool,
  type FindingsInput,
} from '../src/insights/findings.js';
import { gapRepeats, otherOverused } from '../src/insights/labelFindings.js';
import type { Stretch } from '../src/insights/agentTime.js';
import type { Finding, LabelQuestion, LabelUse, McpCall } from '../src/types.js';

// → docs/spec/insights.md#findings

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-12-04T12:00:00.000Z');
const WEEK = 7 * DAY;
const iso = (ms: number): string => new Date(ms).toISOString();

function stretch(goal: number | null, from: number, hours: number, agentId = `a${goal}`): Stretch {
  return { agentId, taskId: 't', originRef: null, goal, from, to: from + hours * HOUR, fallback: false };
}

function input(over: Partial<FindingsInput> = {}): FindingsInput {
  return {
    now: NOW,
    window: { from: NOW - WEEK, to: NOW },
    before: { from: NOW - 2 * WEEK, to: NOW - WEEK },
    stretches: [],
    events: [],
    goalOfAgent: new Map(),
    asks: [],
    askWait: { now: null, before: null },
    allowance: null,
    facts: {
      title: () => null,
      kind: () => 'feature',
      rank: () => null,
      flagged: () => false,
      module: null,
      moduleSupervised: () => false,
    },
    firstSendBack: new Map(),
    merges: [],
    sendBacks: [],
    mcpCalls: [],
    missingResources: [],
    reviewStacks: [],
    labelUses: [],
    advice: [],
    proof: { inUse: false, arrivals: [], evidence: [] },
    aimed: [],
    checkVerdicts: [],
    acted: () => null,
    ...over,
  };
}

test('asks trip when the median wait is up by more than a quarter and an hour, costing the time workers sat parked', () => {
  const parked = {
    kind: 'escalation' as const,
    title: 'q',
    openedAt: iso(NOW - 5 * HOUR),
    settledAt: null,
    open: true,
    agentId: 'w1',
    originRef: null,
  };
  const tripped = askWait(input({ askWait: { now: 3 * HOUR, before: 1.5 * HOUR }, asks: [parked] }));
  assert.equal(tripped.found.length, 1);
  const [f] = tripped.found;
  assert.equal(f!.subject, 'asks');
  assert.equal(f!.cost.kind, 'parked');
  assert.equal(f!.cost.agentMs, 5 * HOUR);
  assert.deepEqual(
    f!.actions.map((a) => [a.kind, a.label]),
    [['needs_you', 'Answer 1 ask']],
  );
  assert.match(f!.lines[0]!.sentence, /2\.0 times as long/);

  assert.equal(askWait(input({ askWait: { now: 1.7 * HOUR, before: 0.5 * HOUR } })).found.length, 1);
  assert.equal(
    askWait(input({ askWait: { now: 1.4 * HOUR, before: HOUR } })).found.length,
    0,
    'up by less than an hour',
  );
  assert.equal(
    askWait(input({ askWait: { now: 11 * HOUR, before: 10 * HOUR } })).found.length,
    0,
    'up by less than a quarter',
  );
  assert.equal(askWait(input()).counted, false, 'nothing answered, nothing counted');
});

test('a goal over twice the agent time of a goal ranked above it trips, with put-first, pause and split', () => {
  const ranks = new Map([
    [1, 1],
    [2, 2],
    [3, 3],
  ]);
  const base = input({
    stretches: [stretch(1, NOW - DAY, 2), stretch(2, NOW - DAY, 3), stretch(3, NOW - 2 * DAY, 7)],
    facts: { ...input().facts, rank: (g) => ranks.get(g) ?? null },
  });
  const { found, counted } = goalOverRank(base);
  assert.ok(counted);
  assert.equal(found.length, 1);
  const [f] = found;
  assert.equal(f!.subject, 'goal:3');
  assert.match(f!.lines[0]!.sentence, /Holds 58% of agent time; it is ranked 3rd\./);
  assert.deepEqual(f!.lines[0]!.goals, [1]);
  assert.equal(f!.cost.agentMs, 5 * HOUR, 'held beyond the goal ranked above');
  assert.deepEqual(
    f!.actions.map((a) => a.id),
    ['put_first:1', 'pause:3', 'split:3'],
  );

  const flagged = goalOverRank({ ...base, facts: { ...base.facts, flagged: (g) => g === 3 } });
  assert.equal(flagged.found.length, 0, 'a goal the operator put first holds what it holds');
  const aboveFlagged = goalOverRank({ ...base, facts: { ...base.facts, flagged: (g) => g === 1 } });
  assert.deepEqual(
    aboveFlagged.found[0]!.actions.map((a) => a.id),
    ['pause:3', 'split:3'],
    'no put-first for a goal already first',
  );
});

test('bug fixes in a module trip when up by half and over two hours; rework is not a bug fix', () => {
  const facts = {
    ...input().facts,
    kind: (g: number) => (g !== 9 ? 'bug' : 'feature'),
    module: (g: number) => (g === 7 ? null : 'billing'),
  };
  const rising = input({
    stretches: [stretch(5, NOW - 2 * DAY, 2), stretch(6, NOW - DAY, 2), stretch(5, NOW - 10 * DAY, 1)],
    facts,
  });
  const { found } = moduleBugs(rising);
  assert.equal(found.length, 1);
  assert.equal(found[0]!.subject, 'module:billing');
  assert.equal(found[0]!.lines[0]!.sentence, 'Bug fixes in billing rose from 1h to 4h.');
  assert.equal(found[0]!.actions[0]!.kind, 'open_goal');
  assert.match(found[0]!.actions[0]!.ticket!.body, /#5, #6/);
  assert.deepEqual(
    found[0]!.actions.map((a) => a.id),
    ['open_goal'],
    "no module_doc without the module's supervisor running",
  );
  const supervised = moduleBugs({ ...rising, facts: { ...facts, moduleSupervised: (m) => m === 'billing' } });
  assert.deepEqual(
    supervised.found[0]!.actions.map((a) => [a.id, a.label]),
    [
      ['open_goal', 'Open a goal to clean up billing'],
      ['module_doc', "Add it to billing's document"],
    ],
  );

  const reworked = moduleBugs({ ...rising, firstSendBack: new Map([[6, NOW - DAY]]) });
  assert.equal(reworked.found.length, 0, 'time after a send-back is rework');
  assert.equal(moduleBugs(input()).counted, false, 'no modules, nothing counted');
});

test('the allowance trips before the reset, costing the slots idle until it', () => {
  const projection = {
    usedPercentage: 80,
    capturedAt: iso(NOW),
    resetsAt: iso(NOW + 3 * DAY),
    ratePerHour: 1,
    exhaustsAt: iso(NOW + DAY),
    beforeReset: true,
    fittedFrom: 5,
  };
  const ranks = new Map([
    [1, 1],
    [2, 4],
  ]);
  const { found } = allowance(
    input({
      allowance: projection,
      stretches: [stretch(1, NOW - WEEK / 2, 84), stretch(2, NOW - WEEK / 2, 84, 'b')],
      facts: { ...input().facts, rank: (g) => ranks.get(g) ?? null },
    }),
  );
  assert.equal(found.length, 1);
  assert.equal(found[0]!.cost.kind, 'at_risk');
  assert.equal(found[0]!.cost.agentMs, 2 * DAY, 'two days idle at the week’s one agent running on average');
  assert.deepEqual(
    found[0]!.actions.map((a) => a.id),
    ['pause:2', 'setup:values'],
  );
  assert.deepEqual(allowance(input({ allowance: { ...projection, beforeReset: false } })), {
    counted: true,
    found: [],
  });
  assert.equal(allowance(input({ allowance: { ...projection, beforeReset: null } })).counted, false);
});

function call(tool: string, ok: boolean): McpCall {
  return {
    id: 'c',
    channel: 'fleet',
    tool,
    agentId: null,
    taskId: null,
    originRef: null,
    ok,
    error: ok ? null : 'refused',
    durationMs: 1,
    args: null,
    argsBytes: 0,
    argsDropped: false,
    createdAt: iso(NOW - HOUR),
  };
}

test('a tool refused on more than half its calls trips, and sends the overseer to setup', () => {
  const { found } = unreachableTool(
    input({ mcpCalls: [call('plan_submit', false), call('plan_submit', false), call('plan_submit', true)] }),
  );
  assert.equal(found.length, 1);
  assert.equal(found[0]!.subject, 'tool:fleet:plan_submit');
  assert.equal(found[0]!.cost.note, '2 refused calls');
  assert.deepEqual(
    found[0]!.actions.map((a) => a.id),
    ['setup:mcp'],
  );
  assert.equal(
    unreachableTool(input({ mcpCalls: [call('x', false), call('x', true)] })).found.length,
    0,
    'half is not more than half',
  );
  assert.equal(unreachableTool(input()).counted, false);
});

test('a resource missing on a goal trips the tool finding, one per goal, and sends the overseer to provide it', () => {
  const missing = (name: string, originRef = 'issue:12') => ({
    originRef,
    goal: 12,
    name,
    askedAt: iso(NOW - 3 * DAY),
  });
  const { counted, found } = unreachableTool(input({ missingResources: [missing('dump.sql'), missing('shot.png')] }));
  assert.equal(counted, true, 'a missing resource is something to count, with no tool called');
  assert.equal(found.length, 1);
  assert.equal(found[0]!.subject, 'resource:issue:12');
  assert.equal(found[0]!.goal, 12);
  assert.equal(found[0]!.lines[0]!.check, 'unreachable_tool');
  assert.match(found[0]!.lines[0]!.sentence, /#12 is missing 2 resources .*dump\.sql.*shot\.png/);
  assert.equal(found[0]!.cost.note, '2 missing resources');
  assert.deepEqual(
    found[0]!.actions.map((a) => a.id),
    ['needs_you', 'proof:12'],
  );
});

test('a review-comment kind trips when it rose three weeks running and is over an hour', () => {
  const weeks = (series: number[]) =>
    series.map((ms, i) => ({
      weekStart: iso(NOW - (4 - i) * WEEK),
      parts: { 'area: web · person': ms, unlabelled: ms * 2 },
    }));
  const { found } = reviewKind(input({ reviewStacks: weeks([0.5 * HOUR, HOUR, 1.5 * HOUR, 2 * HOUR]) }));
  assert.equal(found.length, 1, 'unlabelled is never a kind');
  assert.equal(found[0]!.subject, 'review:area: web · person');
  assert.match(found[0]!.lines[0]!.sentence, /on web from people/);
  assert.equal(found[0]!.cost.agentMs, 2 * HOUR);
  assert.equal(found[0]!.actions[0]!.kind, 'open_goal');
  assert.equal(
    reviewKind(input({ reviewStacks: weeks([HOUR, 0.9 * HOUR, 1.5 * HOUR, 2 * HOUR]) })).found.length,
    0,
    'two weeks rising is not three',
  );
  assert.equal(
    reviewKind(input({ reviewStacks: weeks([0.1 * HOUR, 0.2 * HOUR, 0.3 * HOUR, 0.9 * HOUR]) })).found.length,
    0,
    'under an hour',
  );
});

test('a goal sent back after it merged trips, costing the rework since', () => {
  const merged = { pr: 41, goal: 12, at: NOW - 3 * DAY };
  const sentBack = {
    id: 1,
    goal: 12,
    at: iso(NOW - 2 * DAY),
    kind: 'verdict' as const,
    ref: 'v',
    detail: 'Still red.',
  };
  const { found } = shippedNotHolding(
    input({ merges: [merged], sendBacks: [sentBack], stretches: [stretch(12, NOW - 4 * DAY, 4 * 24)] }),
  );
  assert.equal(found.length, 1);
  assert.equal(found[0]!.subject, 'goal:12');
  assert.equal(found[0]!.cost.agentMs, 2 * DAY);
  assert.equal(found[0]!.lines[0]!.sentence, 'Merged 3 days ago and sent back since.');
  assert.deepEqual(
    found[0]!.actions.map((a) => a.id),
    ['proof:12'],
  );
  const before = { ...sentBack, at: iso(NOW - 4 * DAY) };
  assert.deepEqual(shippedNotHolding(input({ merges: [merged], sendBacks: [before] })), { counted: true, found: [] });
  assert.equal(shippedNotHolding(input()).counted, false);
});

function draft(subject: string, agentMs: number, costUsd: number | null, actions: string[]): Omit<Finding, 'acted'> {
  return {
    subject,
    goal: null,
    lines: [{ check: 'goal_over_rank', filedBy: 'lubbdubb', filer: null, sentence: subject, detail: null, goals: [] }],
    cost: { agentMs, costUsd, kind: 'agent', note: null },
    actions: actions.map((id) => ({
      id,
      kind: 'pause',
      label: id,
      goal: null,
      configTab: null,
      ticket: null,
    })),
  };
}

test('findings on one subject merge, keeping every line, the larger cost and at most three actions', () => {
  const merged = mergeFindings([
    draft('goal:1', HOUR, 5, ['a', 'b']),
    draft('goal:2', 2 * HOUR, null, ['c']),
    draft('goal:1', 3 * HOUR, 1, ['b', 'd', 'e']),
    draft('goal:3', HOUR, null, []),
  ]);
  assert.equal(merged.length, 2, 'a finding with no action is not drawn');
  const one = merged.find((f) => f.subject === 'goal:1')!;
  assert.equal(one.lines.length, 2);
  assert.equal(one.cost.agentMs, 3 * HOUR);
  assert.deepEqual(
    one.actions.map((a) => a.id),
    ['a', 'b', 'd'],
  );
});

test('findings rank by agent time, then money', () => {
  const ranked = rankFindings([
    draft('cheap', HOUR, 1, ['x']),
    draft('long', 5 * HOUR, null, ['x']),
    draft('dear', HOUR, 9, ['x']),
  ]);
  assert.deepEqual(
    ranked.map((f) => f.subject),
    ['long', 'dear', 'cheap'],
  );
});

test('checked and fine lists only what was counted and did not trip', () => {
  const quiet = countFindings(input());
  assert.deepEqual(quiet.findings, []);
  assert.deepEqual(quiet.fine, [], 'nothing counted, nothing called fine');
  const { findings, fine } = countFindings(
    input({
      mcpCalls: [call('plan_submit', false), call('plan_submit', false)],
      askWait: { now: HOUR, before: HOUR },
      acted: (subject) => (subject === 'tool:fleet:plan_submit' ? { action: 'setup:mcp', at: iso(NOW) } : null),
    }),
  );
  assert.deepEqual(
    findings.map((f) => [f.subject, f.acted?.action ?? null]),
    [['tool:fleet:plan_submit', 'setup:mcp']],
  );
  assert.deepEqual(
    fine.map((f) => f.key),
    ['ask_wait'],
  );
});

function use(question: LabelQuestion, label: string, n: number, goal: number | null = 10 + n): LabelUse {
  return {
    question,
    label,
    line: `line ${n}`,
    goal,
    subject: `${question}:${n}`,
    at: iso(NOW - n * HOUR),
    by: 'feature #50',
  };
}

test('three gaps with the same label trip where most should have come from a source the fleet cannot read, and the action files a goal to connect it', () => {
  const source = (n: number, label: string): LabelUse => ({ ...use('source', label, n), subject: `gap:${n}` });
  const two = [use('gap', 'customer', 1), use('gap', 'customer', 2), use('gap', 'other', 3), use('gap', 'other', 4)];
  const sources = [source(1, 'meeting'), source(2, 'meeting'), source(5, 'ticket')];
  assert.deepEqual(
    gapRepeats(input({ labelUses: [...two, ...sources] })),
    { counted: true, found: [] },
    '`other` is never one thing',
  );
  const { found } = gapRepeats(
    input({ labelUses: [...two, use('gap', 'customer', 5), use('send_back', 'misread', 6), ...sources] }),
  );
  assert.equal(found.length, 1);
  assert.equal(found[0]!.subject, 'gap:customer');
  assert.equal(
    found[0]!.lines[0]!.sentence,
    'You had to step in 3 times this week for want of the same thing: customer. Most should have come from: meeting.',
  );
  assert.deepEqual(found[0]!.lines[0]!.goals, [11, 12, 15]);
  const [act] = found[0]!.actions;
  assert.equal(act!.kind, 'open_goal');
  assert.equal(act!.label, 'Open a goal to connect the meeting');
  assert.match(act!.ticket!.body, /- #11: line 1/);
  assert.equal(gapRepeats(input()).counted, false, 'no gap, nothing counted');
});

test('a repeat whose answers belong on the ticket, nowhere, or no source at all is no finding: the notes keep them', () => {
  const missing = [1, 2, 3].map((n) => use('gap', 'nothing-missing', n));
  assert.deepEqual(gapRepeats(input({ labelUses: missing })).found, [], 'a declined plan with nothing missing');
  const gaps = [4, 5, 6].map((n) => use('gap', 'requirement', n));
  const source = (n: number, label: string): LabelUse => ({ ...use('source', label, n), subject: `gap:${n}` });
  assert.deepEqual(gapRepeats(input({ labelUses: gaps })).found, [], 'no source named');
  for (const kept of ['ticket', 'nowhere'])
    assert.deepEqual(
      gapRepeats(input({ labelUses: [...gaps, source(4, kept), source(5, kept), source(6, 'meeting')] })).found,
      [],
      kept,
    );
});

test('`other` over a third of a question’s labels trips, and sends the overseer to the labels to decide', () => {
  const uses = [use('send_back', 'misread', 1), use('send_back', 'other', 2), use('send_back', 'broken', 3)];
  assert.deepEqual(otherOverused(input({ labelUses: uses })), { counted: true, found: [] }, 'a third is not over');
  const { found } = otherOverused(input({ labelUses: [...uses, use('send_back', 'other', 4)] }));
  assert.equal(found.length, 1);
  assert.equal(found[0]!.subject, 'labels:send_back');
  assert.equal(found[0]!.lines[0]!.sentence, '`other` was 2 of the 4 send-back labels this week.');
  assert.deepEqual(
    found[0]!.actions.map((a) => a.kind),
    ['labels'],
  );
  assert.equal(
    otherOverused(input({ labelUses: [use('gap', 'other', 1), use('gap', 'other', 2)] })).found.length,
    0,
    'too few to say',
  );
});

test('a labelled review-comment kind reads as what the comments asked for, and from whom', () => {
  const tail = [0.5, 1, 1.5, 2].map((h, i) => ({
    weekStart: iso(NOW - (4 - i) * WEEK),
    parts: { 'naming · bot': h * HOUR, 'naming · person': 0.1 * HOUR },
  }));
  const { found } = reviewKind(input({ reviewStacks: tail }));
  assert.equal(found.length, 1, 'a person’s naming comments and a bot’s are counted apart');
  assert.equal(found[0]!.subject, 'review:naming · bot');
  assert.match(
    found[0]!.lines[0]!.sentence,
    /^Answering review comments asking for naming from a bot rose 3 weeks running/,
  );
  assert.match(found[0]!.actions[0]!.ticket!.title, /asking for naming$/);
});
