import type {
  FeedKind,
  GoalEvidence,
  ProofPlan,
  SupervisorFeedRow,
  SupervisorGoalPayload,
  SupervisorLine,
  GoalSupervisorLine,
  FeatureSupervisorLine,
  ModuleSupervisorLine,
  SupervisorPick,
  SupervisorSection,
  SupervisorSession,
  SupervisorTimer,
  SupervisorTranscriptPayload,
  TracePayload,
  TraceStep,
  SupervisorWake,
  TranscriptEntry,
  CockpitDecision,
  OfferedMove,
} from '../../web/src/types.js';
import { LAST_WORD_KINDS } from '../../src/store/rows/supervisor.js';

// → docs/spec/feed.md, docs/spec/development.md#the-demo-cockpit

type Script = [minsAgo: number, goal: number | null, kind: FeedKind, text: string][];

const WAKES: Record<number, string> = { 364: 'wake-364-b', 390: 'wake-390-c', 395: 'wake-395-a' };

const SCRIPT: Script = [
  [212, 390, 'woke', 'goal_opened: watching #390'],
  [212, 390, 'read', 'Read the goal: issue, no plan yet, no pull requests'],
  [211, 390, 'action', 'Picked plan-issue — too big for one PR; the provider client has to land first'],
  [211, 390, 'slept', 'No timer set'],
  [96, 395, 'woke', 'agent_finished: refund-ledger part ended done · menu_changed: 2 moves offered'],
  [96, 395, 'read', 'Read the goal: PR #426 open, CI green, one review thread unresolved'],
  [95, 395, 'refused', 'menu_pick merge-pr:426 refused — the key is not on the menu (the thread is unresolved)'],
  [95, 395, 'decided', 'hold — waiting on the reviewer; nothing to do until the thread moves'],
  [95, 395, 'slept', 'No timer set'],
  [58, 364, 'woke', 'arrived: #364 reached production'],
  [47, null, 'woke', 'app_error: new error on production, on no goal: TimeoutException in Billing.Charge (40)'],
  [47, null, 'read', 'the fleet: 3 supervisors, 1 error on no goal'],
  [
    46,
    null,
    'decided',
    'told #364: a TimeoutException in Billing.Charge started on production with your release; the link tied it with #395 — it may be yours',
  ],
  [46, null, 'slept', 'next look in 1h 10m: is the Billing timeout still climbing'],
  [58, 364, 'decided', 'proof_plan_write v2 — one release test and one watch on the shelf-order job'],
  [57, 364, 'action', 'run_agent “Run the release smoke on production” — the plan’s test item needs a reading'],
  [57, 364, 'slept', 'Next timer in 3h 2m: read the weekly-sales job after its next run'],
  [31, 364, 'woke', 'evidence: shelf-order-smoke passed'],
  [31, 364, 'read', 'Read the goal: 2 readings, the watch item has not seen the job run yet'],
  [30, 364, 'decided', 'notes_write — the watch needs Monday’s run; nothing to propose before then'],
  [30, 364, 'slept', 'Next timer in 2h 35m'],
  [12, 390, 'woke', 'menu_changed: plan-part payment-client offered'],
  [12, 390, 'action', 'Picked plan-part payment-client — it unblocks every other part'],
  [11, 390, 'asked', 'ask_operator “Keep the old provider as a fallback for a week?” — a one-tap answer'],
  [11, 390, 'slept', 'No timer set'],
  [4, 395, 'woke', 'world: a review on PR #426 · operator_answered: card answered'],
  [4, 395, 'error', 'The turn failed: the session could not be resumed (exit 1)'],
];

function iso(now: number, minsAgo: number): string {
  return new Date(now - minsAgo * 60_000).toISOString();
}

function rows(now: number): SupervisorFeedRow[] {
  return SCRIPT.map(([mins, goal, kind, text], i) => ({
    id: 1000 + i,
    at: iso(now, mins),
    goal,
    wakeId: goal === null ? 'wake-fleet-a' : (WAKES[goal] ?? null),
    kind,
    text,
  })).reverse();
}

function lastWord(now: number, goal: number | null): SupervisorFeedRow | null {
  return rows(now).find((r) => r.goal === goal && LAST_WORD_KINDS.includes(r.kind)) ?? null;
}

function lines(now: number): GoalSupervisorLine[] {
  return [
    {
      goal: 364,
      status: 'idle',
      lastWakeAt: iso(now, 31),
      turns: 9,
      sessionTurns: 9,
      failedWakes: 0,
      nextTimerAt: iso(now, -155),
      pendingPicks: 0,
      wakesThisHour: 1,
      queuedEvents: 0,
      lastWord: lastWord(now, 364),
      noModule: true,
      questions: [],
    },
    {
      goal: 390,
      status: 'waking',
      lastWakeAt: iso(now, 1),
      turns: 46,
      sessionTurns: 6,
      failedWakes: 0,
      nextTimerAt: null,
      pendingPicks: 1,
      wakesThisHour: 2,
      queuedEvents: 1,
      lastWord: lastWord(now, 390),
      noModule: false,
      questions: [],
    },
    {
      goal: 395,
      status: 'idle',
      lastWakeAt: iso(now, 4),
      turns: 4,
      sessionTurns: 4,
      failedWakes: 1,
      nextTimerAt: null,
      pendingPicks: 0,
      wakesThisHour: 6,
      queuedEvents: 2,
      lastWord: lastWord(now, 395),
      noModule: false,
      questions: [],
    },
  ];
}

function fleetLine(now: number): SupervisorLine {
  return {
    goal: 0,
    status: 'idle',
    lastWakeAt: iso(now, 47),
    turns: 3,
    sessionTurns: 3,
    failedWakes: 0,
    nextTimerAt: iso(now, -70),
    pendingPicks: 0,
    wakesThisHour: 1,
    queuedEvents: 0,
    lastWord: lastWord(now, null),
  };
}

function featureLine(now: number): FeatureSupervisorLine {
  return {
    ...fleetLine(now),
    goal: 350,
    nextTimerAt: null,
    lastWord: null,
    title: 'Checkout and payments',
    noModule: false,
    notes:
      'Refunds keep working on the old provider until every payment has moved (decided on the 2 Dec call).\n' +
      'A failed charge is retried once, never twice — finance asked, after the double-charge in October.',
    case: {
      owner: 350,
      text: 'Customers on the new checkout lose a retried charge today (support queue, 14 this week); the payment move waits on it.',
      writtenAt: new Date(now - 3 * 3_600_000).toISOString(),
    },
    goals: [390],
    questions: [
      {
        id: 7,
        feature: 350,
        goal: 390,
        prompt: 'Should a retried charge show as one line on the receipt, or two?',
        options: ['One line', 'Two lines'],
        recommend: 'One line',
        recommendWhy: 'Support tickets this week ask why a retried charge shows twice.',
        reason: 'The story says nothing about receipts.',
        note: null,
        createdAt: new Date(now - 12 * 60_000).toISOString(),
        passesOnAt: new Date(now + 18 * 60_000).toISOString(),
      },
    ],
  };
}

function moduleLine(now: number): ModuleSupervisorLine {
  return {
    ...fleetLine(now),
    goal: -1,
    nextTimerAt: null,
    lastWord: null,
    name: 'payments',
    doc: 'docs/architecture/payments.md',
    notes:
      'Every provider call goes through the payment client; no feature calls a provider directly.\n' +
      'Watching: checkout and refunds both want their own retry policy — raised as a card on 3 Dec.',
    case: null,
    features: [350],
    questions: [],
  };
}

function allTimers(now: number): SupervisorTimer[] {
  return [
    ...timers(now, 364),
    {
      id: 9,
      goal: 0,
      dueAt: iso(now, -70),
      note: 'See whether the Billing timeout is still climbing',
      createdAt: iso(now, 46),
      firedAt: null,
    },
    {
      id: 6,
      goal: 390,
      dueAt: iso(now, -40),
      note: 'Check the payment client’s CI once the rerun lands',
      createdAt: iso(now, 11),
      firedAt: null,
    },
  ].sort((a, b) => a.dueAt.localeCompare(b.dueAt));
}

/** A burst of 40 wakes 51–56 minutes ago and 12 spread since, each back an hour after it was used. */
function wakesBack(now: number): string[] {
  const burst = Array.from({ length: 40 }, (_, i) => 3.5 + (5 * i) / 39);
  const spread = Array.from({ length: 12 }, (_, i) => 22 + (30 * i) / 11);
  return [...burst, ...spread].map((m) => new Date(now + m * 60_000).toISOString());
}

export function fixtureSupervisorSection(now: number): SupervisorSection {
  return {
    feed: rows(now),
    supervisors: lines(now),
    fleet: fleetLine(now),
    features: [featureLine(now)],
    modules: [moduleLine(now)],
    placedGoals: [],
    budget: {
      maxWakes: 3,
      wakesPerHour: 6,
      fleetWakesPerHour: 60,
      fleetWakesThisHour: 52,
      fleetWakesBack: wakesBack(now),
      resetAt: null,
      featureWakesPerHour: 6,
      moduleWakesPerHour: 4,
      turnsPerSession: 40,
    },
    timers: allTimers(now),
  };
}

function proofPlan(now: number): ProofPlan {
  return {
    goal: 364,
    version: 2,
    status: 'accepted',
    cannotCheck: null,
    note: 'Fine — but read the job on a Monday, the only day it reorders.',
    doneWhen: 'The smoke passes on production and one weekly run is seen reordering the shelves.',
    createdAt: iso(now, 58),
    items: [
      {
        id: 'shelf-order-smoke',
        kind: 'test',
        what: 'The homepage shelves render in last week’s sales order',
        how: 'skill: release-smoke',
        passWhen: 'The first three titles match the sales report’s top three',
      },
      {
        id: 'weekly-reorder',
        kind: 'watch',
        what: 'The weekly-sales job reorders the shelves without errors',
        how: 'script: scripts/read-job-log.sh weekly-sales',
        passWhen: 'No error lines and the order changed',
        seenWhen: 'A run of the job is in the log after the release',
        environment: 'production',
      },
    ],
  };
}

function evidence(now: number): GoalEvidence[] {
  return [
    {
      id: 71,
      goal: 364,
      item: 'shelf-order-smoke',
      environment: 'production',
      verdict: 'pass',
      seen: 1,
      summary: 'Top three shelves match the sales report',
      detail:
        '$ release-smoke --env production --check shelves\n' +
        'shelf[0] = "The Glass Orchard" (rank 1) ok\nshelf[1] = "Ninefold" (rank 2) ok\nshelf[2] = "Low Tide" (rank 3) ok\n' +
        '3/3 checks passed in 4.2s',
      capture: null,
      byAgent: 'agent_7f3e',
      createdAt: iso(now, 32),
    },
    {
      id: 72,
      goal: 364,
      item: 'weekly-reorder',
      environment: 'production',
      verdict: 'unknown',
      seen: 0,
      summary: 'The job has not run since the release',
      detail: '$ scripts/read-job-log.sh weekly-sales --since release\n(no runs found since 2026-11-30T09:12Z)',
      capture: null,
      byAgent: 'agent_7f3e',
      createdAt: iso(now, 32),
    },
  ];
}

function picks(now: number, goal: number): SupervisorPick[] {
  if (goal !== 390) return [];
  return [
    {
      id: 18,
      goal: 390,
      key: 'plan-part:issue:390:part:payment-client',
      action: null,
      note: 'Land the client behind a flag; nothing calls it yet.',
      reason: 'It unblocks every other part',
      status: 'pending',
      detail: null,
      createdAt: iso(now, 12),
      closedAt: null,
      wakeId: 'wake-390-c',
    },
  ];
}

function timers(now: number, goal: number): SupervisorTimer[] {
  if (goal !== 364) return [];
  return [
    {
      id: 5,
      goal: 364,
      dueAt: iso(now, -155),
      note: 'Read the weekly-sales job after its next run',
      createdAt: iso(now, 30),
      firedAt: null,
    },
  ];
}

const SESSIONS: Record<number, string[]> = {
  364: ['5d1c2a8e-3b4f-4c6d-9e0a-1b2c3d4e5f60'],
  390: ['9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', '0f1e2d3c-4b5a-4968-8776-655443322110'],
  395: ['7e6d5c4b-3a29-4180-9f8e-7d6c5b4a3928'],
};

const WAKE_TIMES: Record<number, number[]> = {
  364: [31, 58, 120, 190],
  390: [1, 12, 211, 600, 1440],
  395: [4, 96, 160, 300],
};

function wakes(now: number, goal: number): SupervisorWake[] {
  const sessions = SESSIONS[goal] ?? [];
  return (WAKE_TIMES[goal] ?? []).map((mins, i) => {
    const running = goal === 390 && i === 0;
    const failed = goal === 395 && i === 0;
    const input = 18_000 + (WAKE_TIMES[goal]!.length - i) * 4_200;
    const cached = i % 3 === 1 ? Math.round(input * 0.88) : Math.round(input * 0.05);
    return {
      wakeId: i === 0 ? (WAKES[goal] ?? `wake-${goal}-${i}`) : `wake-${goal}-${i}`,
      goal,
      sessionId: goal === 390 && i >= 2 ? sessions[1]! : sessions[0]!,
      startedAt: iso(now, mins),
      endedAt: running ? null : iso(now, mins - 0.5),
      outcome: running ? null : failed ? 'failed' : 'ok',
      costUsd: running ? null : Math.round((input - cached) * 0.0000012 * 1000) / 1000 + 0.004,
      inputTokens: running ? null : input,
      outputTokens: running ? null : 380 + i * 40,
      cacheReadTokens: running ? null : cached,
      cacheCreationTokens: running ? null : input - cached - 900,
    };
  });
}

const NOTES: Record<number, string> = {
  364:
    'Aim: prove the shelf order on production.\n' +
    'Decided: smoke passed (reading 71). The watch item needs Monday’s weekly-sales run — the job only reorders on Mondays (operator’s note on the plan).\n' +
    'Waiting on: the Monday run. Timer set for after it.\n' +
    'Ruled out: proposing a verdict before the watch item has seen the job run.',
  390:
    'Aim: move payments to the new provider in four parts.\n' +
    'Decided: payment-client first — every other part calls it. Keep it behind a flag.\n' +
    'Asked the operator whether to keep the old provider as a fallback for a week; refunds waits on the answer.',
  395: 'Aim: land PR #426.\nWaiting on: the reviewer’s unresolved thread. Do not merge until it is resolved.',
};

export function fixtureSupervisorGoal(now: number, goal: number): SupervisorGoalPayload {
  return {
    goal,
    line: lines(now).find((l) => l.goal === goal) ?? null,
    picks: picks(now, goal),
    timers: timers(now, goal),
    proofPlan: goal === 364 ? proofPlan(now) : null,
    evidence: goal === 364 ? evidence(now).map((e) => ({ ...e, captureUrl: null, captureKind: null })) : [],
    feed: rows(now).filter((r) => r.goal === goal),
    notes: NOTES[goal] ?? '',
    wakes: wakes(now, goal),
    sessions: sessions(now, goal),
    previews: [],
  };
}

function transcript(now: number, goal: number): TranscriptEntry[] {
  const at = (mins: number): string => iso(now, mins);
  const usage = (input: number, cacheRead: number, output: number) => ({
    input,
    cacheRead,
    cacheCreation: input - cacheRead - 600,
    output,
  });
  if (goal === 390)
    return [
      {
        at: at(211),
        role: 'wake',
        text: `You are resuming from your notes.\n\n# Goal #390\n…the goal brief, the events and the menu…\n\n## Notes\n${NOTES[390]}`,
        truncated: true,
      },
      {
        at: at(211),
        role: 'assistant',
        text: 'The goal is too big for one pull request; the provider client has to land first.',
        usage: usage(14_200, 0, 210),
      },
      {
        at: at(211),
        role: 'tool_call',
        tool: 'mcp__lubbdubb__menu_pick',
        text: '{\n  "key": "plan-issue|issue:390|plan-issue",\n  "reason": "Too big for one PR; the provider client has to land first"\n}',
      },
      { at: at(211), role: 'tool_result', text: 'Picked. A cycle will run it when a slot is free.' },
      {
        at: at(12),
        role: 'wake',
        text: '# Goal #390\n…the goal brief…\n\n## Events\n- menu_changed: plan-part payment-client offered\n\n## Menu\n- plan-part|issue:390:part:payment-client …',
        truncated: true,
      },
      {
        at: at(12),
        role: 'thinking',
        text: 'payment-client is the part every other part depends on, so it goes first.',
      },
      {
        at: at(12),
        role: 'tool_call',
        tool: 'mcp__lubbdubb__menu_pick',
        text: '{\n  "key": "plan-part:issue:390:part:payment-client",\n  "note": "Land the client behind a flag; nothing calls it yet.",\n  "reason": "It unblocks every other part"\n}',
        usage: usage(31_400, 2_100, 340),
      },
      { at: at(12), role: 'tool_result', text: 'Picked.' },
      {
        at: at(11),
        role: 'tool_call',
        tool: 'mcp__lubbdubb__ask_operator',
        text: '{\n  "question": "Keep the old provider as a fallback for a week?",\n  "reason": "A one-tap answer"\n}',
        usage: usage(32_100, 31_200, 120),
      },
      { at: at(11), role: 'tool_result', text: 'Card raised.' },
      {
        at: at(11),
        role: 'assistant',
        text: 'Picked payment-client and asked about the fallback. Nothing more to do until one of them moves.',
      },
      {
        at: at(1),
        role: 'wake',
        text: '# Goal #390\n…the goal brief…\n\n## Events\n- agent_finished: payment-client ended done',
        truncated: true,
      },
    ];
  return [
    { at: at(58), role: 'wake', text: `# Goal #${goal}\n…the goal brief, the events and the menu…`, truncated: true },
    { at: at(58), role: 'assistant', text: 'Reading the goal before deciding.', usage: usage(22_000, 1_100, 180) },
    { at: at(58), role: 'tool_call', tool: 'mcp__lubbdubb__goal_read', text: '{\n  "what": "the goal"\n}' },
    { at: at(58), role: 'tool_result', text: 'Issue, plan, pull requests and readings for the goal…', truncated: true },
    {
      at: at(57),
      role: 'tool_call',
      tool: 'mcp__lubbdubb__hold',
      text: '{\n  "reason": "Nothing to do until the next event"\n}',
      usage: usage(24_800, 21_900, 90),
    },
    { at: at(57), role: 'tool_result', text: 'Held.' },
  ];
}

function sessions(now: number, goal: number): SupervisorSession[] {
  return (SESSIONS[goal] ?? []).map((sessionId, i) => {
    const mine = wakes(now, goal).filter((w) => w.sessionId === sessionId);
    return {
      sessionId,
      wakes: i === 0 && goal === 390 ? 6 : Math.max(1, mine.length),
      firstAt: mine[mine.length - 1]?.startedAt ?? iso(now, 60),
      lastAt: mine[0]?.startedAt ?? iso(now, 30),
    };
  });
}

export function fixtureSupervisorTranscript(
  now: number,
  goal: number,
  session: string | null,
): SupervisorTranscriptPayload {
  const inUse = sessions(now, goal)[0]?.sessionId ?? null;
  const chosen = session ?? inUse;
  return {
    goal,
    session: chosen,
    entries: chosen === null ? null : chosen === inUse ? transcript(now, goal) : null,
  };
}

/** More of the orchestrator's work than the cockpit fixture carries: a few cycles' decisions, and each goal's unpicked menu. */
export function fixtureOrchestration(now: number): { decisions: CockpitDecision[]; offered: OfferedMove[] } {
  const decision = (
    id: string,
    cycle: number,
    mins: number,
    type: CockpitDecision['action']['type'],
    reason: string,
    subjectRef: string | null,
    outcome: CockpitDecision['outcome'],
    detail: string,
    rule: string | null,
  ): CockpitDecision => ({
    id,
    cycleId: `cycle-${cycle}`,
    action: { type, reason },
    subjectRef,
    outcome,
    detail,
    rule,
    admission: null,
    createdAt: iso(now, mins),
  });
  return {
    decisions: [
      decision(
        'dec-o1',
        104,
        0.2,
        'dispatch_code_agent',
        'Part payment-client of #390, picked by its supervisor',
        'issue:390:part:payment-client',
        'executed',
        'Dispatched agent onto issue/390/payment',
        'plan-part',
      ),
      decision(
        'dec-o2',
        104,
        0.2,
        'dispatch_code_agent',
        'Run the release smoke on production',
        'issue:364:run:a1',
        'deferred',
        'No slot free: 5 of 5 agents out',
        'supervisor-run',
      ),
      decision(
        'dec-o3',
        104,
        0.2,
        'set_work_item_state',
        'Move #390 to In progress',
        'issue:390',
        'executed',
        'State set',
        null,
      ),
      decision(
        'dec-o4',
        100,
        16,
        'dispatch_desk_agent',
        'Appraise #341',
        'issue:341',
        'skipped',
        'An agent is already on issue:341',
        'issue-appraisal',
      ),
      decision(
        'dec-o5',
        99,
        22,
        'escalate_to_human',
        'Keep the old provider as a fallback?',
        'issue:390',
        'executed',
        'Card raised',
        null,
      ),
      decision(
        'dec-o6',
        97,
        30,
        'dispatch_code_agent',
        'Address review on PR #426',
        'pr:426',
        'rejected',
        'The pick left the menu: the thread was resolved',
        'pr-review-feedback',
      ),
    ],
    offered: [
      {
        goal: 395,
        key: 'reply_on_pr|pr:426|pr-review-reply',
        rule: 'pr-review-reply',
        type: 'reply_on_pr',
        summary: 'Reply to the reviewer on PR #426',
        since: iso(now, 42),
      },
      {
        goal: 390,
        key: 'dispatch_code_agent|issue:390:part:refunds|plan-part|partId=refunds',
        rule: 'plan-part',
        type: 'dispatch_code_agent',
        summary: 'Part refunds: move refunds onto the new provider',
        held: 'the part waits on payment-client',
        since: iso(now, 12),
      },
      {
        goal: 364,
        key: 'no_op|issue:364|watch',
        rule: 'watch',
        type: 'no_op',
        summary: 'Nothing to run until the watch sees the job',
        since: iso(now, 6),
      },
    ],
  };
}

/** The demo's trace: the #390 payment-client worker told in full, and any other decision as its rule and its cycle. */
export function fixtureTrace(
  now: number,
  of: string,
  decisions: readonly CockpitDecision[] = fixtureOrchestration(now).decisions,
): TracePayload | null {
  const at = (mins: number): string => iso(now, mins);
  const story: TraceStep[] = [
    {
      actor: 'rules',
      at: null,
      title: 'Rule plan-part offered it',
      detail: 'Part payment-client of #390 · plan-part:issue:390:part:payment-client',
      said: null,
      tone: 'context',
    },
    {
      actor: 'supervisor',
      at: at(13),
      title: 'Supervisor #390 woke',
      detail: 'Woken by: plan approved by the operator; menu changed: 4 parts offered',
      said: null,
      tone: 'done',
    },
    {
      actor: 'supervisor',
      at: at(12),
      title: 'Supervisor #390 picked it',
      detail: 'Note for the worker: Land the client behind a flag; nothing calls it yet.',
      said: 'It unblocks every other part',
      tone: 'done',
    },
    {
      actor: 'executor',
      at: at(0.2),
      title: 'Cycle cycle-104 ran it',
      detail: 'Dispatched agent onto issue/390/payment',
      said: null,
      tone: 'done',
    },
    {
      actor: 'worker',
      at: at(0.2),
      title: 'Move checkout to the new payment provider (#390 · payment-client)',
      detail: 'running · issue/390/payment',
      said: null,
      tone: 'done',
    },
    {
      actor: 'supervisor',
      at: null,
      title: 'Supervisor #390 is told when it next wakes',
      detail: 'Part payment-client of #390: executed',
      said: null,
      tone: 'waiting',
    },
  ];
  if (of === 'decision:dec-o1' || of === 'pick:18' || of.startsWith('task:'))
    return { of, goal: 390, taskId: null, decisionId: 'dec-o1', pickId: 18, steps: story };
  const decision = decisions.find((d) => `decision:${d.id}` === of);
  if (decision === undefined) return null;
  const goal = /^issue:(\d+)/.exec(decision.subjectRef ?? '')?.[1];
  return {
    of,
    goal: goal === undefined ? null : Number(goal),
    taskId: null,
    decisionId: decision.id,
    pickId: null,
    steps: [
      {
        actor: 'rules',
        at: null,
        title: decision.rule === null ? 'Offered by the rules' : `Rule ${decision.rule} offered it`,
        detail: decision.action.reason,
        said: null,
        tone: 'context',
      },
      {
        actor: 'executor',
        at: decision.createdAt,
        title: `Cycle ${decision.cycleId} ${decision.outcome === 'executed' ? 'ran it' : decision.outcome}`,
        detail: decision.detail,
        said: null,
        tone: decision.outcome === 'executed' ? 'done' : decision.outcome === 'deferred' ? 'waiting' : 'refused',
      },
    ],
  };
}
