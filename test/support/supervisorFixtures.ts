import type {
  FeedKind,
  GoalEvidence,
  ProofPlan,
  SupervisorFeedRow,
  SupervisorGoalPayload,
  SupervisorLine,
  SupervisorPick,
  SupervisorSection,
  SupervisorTimer,
} from '../../web/src/types.js';

// → docs/spec/06-feed.md, docs/spec/19-development.md#the-demo-cockpit

type Script = [minsAgo: number, goal: number, kind: FeedKind, text: string][];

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
    wakeId: WAKES[goal] ?? null,
    kind,
    text,
  })).reverse();
}

function lines(now: number): SupervisorLine[] {
  return [
    {
      goal: 364,
      status: 'idle',
      lastWakeAt: iso(now, 31),
      turns: 9,
      failedWakes: 0,
      nextTimerAt: iso(now, -155),
      pendingPicks: 0,
    },
    {
      goal: 390,
      status: 'waking',
      lastWakeAt: iso(now, 1),
      turns: 6,
      failedWakes: 0,
      nextTimerAt: null,
      pendingPicks: 1,
    },
    {
      goal: 395,
      status: 'idle',
      lastWakeAt: iso(now, 4),
      turns: 4,
      failedWakes: 1,
      nextTimerAt: null,
      pendingPicks: 0,
    },
  ];
}

export function fixtureSupervisorSection(now: number): SupervisorSection {
  return { decider: 'supervisor', feed: rows(now), supervisors: lines(now) };
}

function proofPlan(now: number): ProofPlan {
  return {
    goal: 364,
    version: 2,
    status: 'accepted',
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

export function fixtureSupervisorGoal(now: number, goal: number): SupervisorGoalPayload {
  return {
    goal,
    line: lines(now).find((l) => l.goal === goal) ?? null,
    picks: picks(now, goal),
    timers: timers(now, goal),
    proofPlan: goal === 364 ? proofPlan(now) : null,
    evidence: goal === 364 ? evidence(now) : [],
    feed: rows(now).filter((r) => r.goal === goal),
  };
}
