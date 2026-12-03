import { buildAllowanceInsights } from '../../src/insights/allowanceInsights.js';
import {
  InsightsQuery,
  resolveWindow,
  runInWindow,
  sinceOrEpoch,
  timelineSpan,
  trendSince,
  windowView,
  type ResolvedWindow,
} from '../../src/insights/insightsWindow.js';
import { buildOperatorInsights, type OperatorRow } from '../../src/insights/operatorInsights.js';
import { buildReliabilityInsights } from '../../src/insights/reliabilityInsights.js';
import { buildRemedyInsights, isReturnOrigin } from '../../src/insights/remedyInsights.js';
import { buildReviewLabelInsights } from '../../src/insights/reviewLabelInsights.js';
import { buildSpendGoals, buildSpendInsights, phaseLabel, PHASE_ORDER } from '../../src/insights/spendInsights.js';
import { buildSpendTrend } from '../../src/insights/spendTrend.js';
import { buildSurfaceReach } from '../../src/insights/surfaceReachInsights.js';
import { buildThroughputInsights, throughputMeasureLabel } from '../../src/insights/throughputInsights.js';
import { ruleName } from '../../src/insights/taskTypeSpend.js';
import { issueOriginRef } from '../../src/issueOrigins.js';
import { DESKTOP_TOOL_NAMES, TOOL_NAMING } from '../../src/mcp/names.js';
import { CAUSE_COPY, GUARD_COPY } from '../../src/remedies/remedies.js';
import { USAGE_COPY } from '../../src/usage/eventCopy.js';
import type {
  AccountRateLimits,
  Agent,
  AgentStatus,
  IssueRun,
  PoolFleetReading,
  PrReplySent,
  PrThreadLabel,
  Remedy,
  RemedyCause,
  RemedyGuard,
  RemedyKind,
  RetroMiss,
  SurfaceReach,
  TaskSummary,
  UsageEvent,
  WorkNode,
  WorldEvent,
  WorldEventKind,
} from '../../src/types.js';
import type {
  AllowancePayload,
  LessonInsights,
  McpChannelUsage,
  McpInsights,
  McpNamingTotal,
  McpPhaseUsage,
  McpQuietTool,
  McpSilentRun,
  McpToolUsage,
  McpUsagePayload,
  PoolInsightsPayload,
  PoolRollupRow,
  PoolStatePayload,
  PoolTrends,
  ReliabilityPayload,
  SpendPayload,
  SpendTrendPayload,
  ThroughputPayload,
  UsagePayload,
} from '../../src/wire.js';
import type { DemoRoutes } from './demoRoutes.js';

// → docs/spec/10-development.md#the-hosted-demo

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

interface GoalSeed {
  n: number;
  title: string;
  prs: number[];
  parts?: string[];
  endDays: number;
  spanDays: number;
  reds: number;
  open?: number;
}

const GOALS: GoalSeed[] = [
  {
    n: 390,
    title: 'Move checkout to the new payment provider',
    prs: [406, 413, 414],
    parts: ['client', 'payments', 'refunds'],
    endDays: 0.08,
    spanDays: 6,
    reds: 3,
    open: 2,
  },
  { n: 364, title: 'Order the homepage shelves by last week’s sales', prs: [410], endDays: 0.04, spanDays: 2, reds: 1 },
  { n: 395, title: 'Every refund writes a ledger entry', prs: [403], endDays: 0.9, spanDays: 3, reds: 2 },
  {
    n: 382,
    title: 'Let a customer cancel an order before it is dispatched',
    prs: [405],
    endDays: 3,
    spanDays: 2.5,
    reds: 1,
  },
  {
    n: 359,
    title: 'Send order confirmations through the new email provider',
    prs: [401],
    endDays: 6,
    spanDays: 2,
    reds: 0,
  },
  {
    n: 345,
    title: 'The stock sync drops its claim when the shop restarts mid-run',
    prs: [400],
    endDays: 9,
    spanDays: 1.5,
    reds: 2,
  },
  { n: 388, title: 'Search by author as well as title', prs: [412], endDays: 0.1, spanDays: 2, reds: 2, open: 1 },
  { n: 398, title: 'Halve the book page’s image weight', prs: [411], endDays: 0.2, spanDays: 1.5, reds: 0, open: 1 },
  { n: 376, title: 'Apply discount codes at checkout', prs: [409], endDays: 0.15, spanDays: 2, reds: 1, open: 1 },
  {
    n: 368,
    title: 'Import the distributor’s nightly stock feed',
    prs: [435, 436],
    parts: ['parse', 'update'],
    endDays: 0.05,
    spanDays: 1.2,
    reds: 1,
    open: 2,
  },
  { n: 396, title: 'Rebuild the admin console header', prs: [426], endDays: 0.3, spanDays: 1, reds: 0, open: 1 },
  { n: 352, title: 'Show stock levels on the book page', prs: [397], endDays: 12, spanDays: 2, reds: 1 },
  {
    n: 341,
    title: 'The book page shows the first edition’s cover for a reissue',
    prs: [393],
    endDays: 15,
    spanDays: 1,
    reds: 0,
  },
  { n: 333, title: 'Let customers save books for later', prs: [391], endDays: 18, spanDays: 3, reds: 2 },
  { n: 332, title: 'Filter search results by format and price', prs: [389], endDays: 22, spanDays: 2.5, reds: 1 },
  { n: 329, title: 'Show estimated delivery dates at checkout', prs: [387], endDays: 26, spanDays: 2, reds: 1 },
  { n: 326, title: 'Offer gift wrap on the basket', prs: [386], endDays: 29, spanDays: 1.5, reds: 0 },
  { n: 323, title: 'Remember a customer’s last shipping address', prs: [385], endDays: 33, spanDays: 2, reds: 2 },
  { n: 319, title: 'Send a dispatch email with the tracking link', prs: [384], endDays: 37, spanDays: 1.5, reds: 1 },
  { n: 316, title: 'Paginate the order history page', prs: [383], endDays: 41, spanDays: 1, reds: 0 },
  { n: 312, title: 'Show a book’s page count and dimensions', prs: [381], endDays: 45, spanDays: 1, reds: 1 },
  {
    n: 309,
    title: 'Import publisher metadata from ONIX feeds',
    prs: [378, 380],
    parts: ['parse', 'import'],
    endDays: 49,
    spanDays: 4,
    reds: 3,
  },
  { n: 305, title: 'Add a returns policy page', prs: [377], endDays: 53, spanDays: 0.8, reds: 0 },
];

const PATHS = [
  'src/checkout/payment.ts',
  'src/checkout/refunds.ts',
  'src/catalogue/search.ts',
  'src/catalogue/bookPage.tsx',
  'src/admin/header.tsx',
  'src/stock/feed.ts',
  'test/checkout/refunds.test.ts',
];

const REVIEW_AREAS = [
  { area: 'checkout', path: '^src/checkout/' },
  { area: 'catalogue', path: '^src/catalogue/' },
  { area: 'admin', path: '^src/admin/' },
  { area: 'stock', path: '^src/stock/' },
];

const REVIEWERS = [
  { name: 'Priya Raman', bot: false },
  { name: 'Tom Beck', bot: false },
  { name: 'coderabbitai[bot]', bot: true },
];

const CI_CAUSES: RemedyCause[] = [
  'flake',
  'flake',
  'stale_test',
  'missed_gate',
  'contract_drift',
  'environment',
  'defect',
];
const REVIEW_CAUSES: RemedyCause[] = ['missed_requirement', 'convention', 'convention', 'approach', 'docs', 'clarity'];
const GUARDS: RemedyGuard[] = ['local_check', 'documented', 'undocumented', 'undocumented', 'unpreventable'];

const SUMMARIES: Record<RemedyKind, string[]> = {
  ci: [
    'The basket snapshot test pinned a price the seed no longer carries.',
    'Lint flagged a floating promise in the refund handler; `npm run lint` locally would have caught it.',
    'The e2e checkout job timed out waiting on the payment sandbox, then passed on rerun.',
    'A type in the order client drifted from the provider’s new schema.',
  ],
  review: [
    'The reviewer asked for the refund amount to be shown in the customer’s currency.',
    'Repository convention is one exported component per file; the PR added two.',
    'Asked to read the stock level from the cache rather than querying per row.',
    'The README section on discount codes was out of date after the change.',
  ],
};

interface History {
  agents: Agent[];
  tasks: TaskSummary[];
  nodes: WorkNode[];
  runs: IssueRun[];
  events: WorldEvent[];
  usage: UsageEvent[];
  closures: { number: number; closedAt: string }[];
  remedies: Remedy[];
  retroMisses: RetroMiss[];
  labels: PrThreadLabel[];
  replies: PrReplySent[];
  readings: AccountRateLimits[];
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(r: () => number, from: readonly T[]): T {
  return from[Math.floor(r() * from.length)]!;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;
const iso = (ms: number): string => new Date(ms).toISOString();

interface Step {
  originRef: string;
  title: string;
  rule: string;
  cost: [number, number];
  minutes: [number, number];
  before?: (at: number) => void;
  after?: (at: number, agentId: string, taskId: string) => void;
}

function buildHistory(now: number): History {
  const h: History = {
    agents: [],
    tasks: [],
    nodes: [],
    runs: [],
    events: [],
    usage: [],
    closures: [],
    remedies: [],
    retroMisses: [],
    labels: [],
    replies: [],
    readings: [],
  };
  let seq = 0;
  const event = (kind: WorldEventKind, ref: string, summary: string, at: number): void => {
    if (at <= now) h.events.push({ id: `ev-${++seq}`, kind, ref, summary, createdAt: iso(at) });
  };

  const run = (
    r: () => number,
    step: Step,
    startMs: number,
    slotMs: number,
    status: AgentStatus | null,
  ): { agentId: string; taskId: string; endMs: number } => {
    const id = `agent_${Math.floor(r() * 36 ** 5)
      .toString(36)
      .padStart(5, '0')}`;
    const taskId = `task_${id.slice(6)}`;
    const minutes = step.minutes[0] + r() * (step.minutes[1] - step.minutes[0]);
    const endMs = Math.min(startMs + Math.min(minutes * MIN, slotMs * 0.8), now - MIN);
    const roll = r();
    const settled: AgentStatus =
      status ?? (roll < 0.06 ? 'failed' : roll < 0.09 ? 'crashed' : roll < 0.11 ? 'killed' : 'done');
    const measured = !(settled === 'crashed' && roll < 0.075);
    const cost = round2(step.cost[0] + r() * (step.cost[1] - step.cost[0]));
    h.tasks.push({
      id: taskId,
      kind: 'code',
      title: step.title,
      branch: null,
      originRef: step.originRef,
      originTitle: null,
      originSummary: null,
      dispatchReason: null,
      rule: step.rule,
      ciChecks: step.rule === 'pr-ci-failing' ? [pick(r, ['test (node 22)', 'lint', 'e2e: checkout'])] : null,
      status: settled === 'done' ? 'done' : 'failed',
      agentId: id,
      createdAt: iso(startMs),
      updatedAt: iso(endMs),
    });
    h.agents.push({
      id,
      taskId,
      status: settled,
      cwd: '/srv/inkwell-books',
      pid: null,
      waitingReason: null,
      sessionId: null,
      startedAt: iso(startMs),
      endedAt: iso(endMs),
      costUsd: measured ? cost : null,
      inputTokens: measured ? Math.round(cost * 180_000) : null,
      outputTokens: measured ? Math.round(cost * 9_000) : null,
      cacheReadTokens: measured ? Math.round(cost * 1_150_000) : null,
      cacheCreationTokens: measured ? Math.round(cost * 62_000) : null,
      numTurns: measured ? Math.round(cost * 14) + 3 : null,
      steps: null,
      note: null,
      notedAt: null,
      resumedAt: null,
      resumeAttempts: 0,
    });
    if (measured) {
      for (let i = 1; i <= 4; i++) {
        h.usage.push({ agentId: id, costUsd: round2(cost / 4), at: iso(startMs + ((endMs - startMs) * i) / 4) });
      }
    }
    return { agentId: id, taskId, endMs };
  };

  for (const goal of GOALS) {
    const r = rng(goal.n * 7919);
    const root = issueOriginRef('root', goal.n);
    const endMs = now - goal.endDays * DAY;
    const startMs = endMs - goal.spanDays * DAY;
    const closed = goal.open === undefined;
    h.runs.push({
      originRef: root,
      issueNumber: goal.n,
      title: goal.title,
      body: '',
      labels: ['lubbdubb-watch'],
      linkedPrNumber: goal.prs[0] ?? null,
      workItemState: closed ? 'Closed' : 'Active',
      startedAt: iso(startMs),
      completedAt: closed ? iso(endMs) : null,
      outcome: closed ? 'judged' : null,
      dismissedAt: null,
      dismissNote: null,
      updatedAt: iso(endMs),
    });
    event('issue_opened', root, `Issue #${goal.n} opened: ${goal.title}`, startMs - 2 * HOUR);

    const steps: Step[] = [
      {
        originRef: issueOriginRef('appraisal', goal.n),
        title: `Appraise #${goal.n}`,
        rule: 'issue-appraisal',
        cost: [0.18, 0.55],
        minutes: [5, 12],
      },
      {
        originRef: issueOriginRef('plan', goal.n),
        title: `Plan #${goal.n}`,
        rule: 'issue-plan',
        cost: [0.6, 1.6],
        minutes: [14, 32],
      },
    ];
    let redsLeft = goal.reds;
    goal.prs.forEach((pr, i) => {
      const part = goal.parts?.[i];
      const buildRef = part === undefined ? root : issueOriginRef('part', goal.n, part);
      const prRef = `pr:${pr}`;
      const merges = closed || i < goal.prs.length - (goal.open ?? 0);
      h.nodes.push({
        ref: prRef,
        kind: 'pr',
        parentRef: buildRef,
        baseRef: null,
        title: goal.title,
        status: merges ? 'merged' : 'open',
        terminal: merges,
        provenance: null,
        firstSeenAt: iso(startMs),
        lastSeenAt: iso(now),
      });
      steps.push({
        originRef: buildRef,
        title: part === undefined ? `${goal.title} (#${goal.n})` : `${goal.title} (#${goal.n} · ${part})`,
        rule: part === undefined ? 'issue-pickup' : 'plan-part',
        cost: [1.6, 5.4],
        minutes: [35, 110],
        after: (at) => {
          event('pr_opened', prRef, `PR #${pr} opened: ${goal.title}`, at);
          event('pr_ci', prRef, `PR #${pr} CI pending`, at + 2 * MIN);
          if (redsLeft === 0) event('pr_ci', prRef, `PR #${pr} CI passing`, at + 18 * MIN);
        },
      });
      const reds = i === goal.prs.length - 1 ? redsLeft : Math.min(redsLeft, 1);
      redsLeft -= reds;
      for (let red = 0; red < reds; red++) {
        steps.push({
          originRef: `${prRef}:ci`,
          title: `Fix failing CI on PR #${pr}`,
          rule: 'pr-ci-failing',
          cost: [0.35, 1.4],
          minutes: [8, 28],
          before: (at) => event('pr_ci', prRef, `PR #${pr} CI failing`, at - 15 * MIN),
          after: (at, agentId, taskId) => {
            event('pr_ci', prRef, `PR #${pr} CI passing`, at + 16 * MIN);
            if (r() < 0.85) remedy('ci', pr, root, agentId, taskId, at);
          },
        });
      }
      const comments = 1 + Math.floor(r() * 3);
      steps.push({
        originRef: `${prRef}:comments`,
        title: `Answer review on PR #${pr}`,
        rule: 'pr-review-comment',
        cost: [0.3, 1.1],
        minutes: [10, 30],
        before: (at) => {
          for (let c = 0; c < comments; c++) {
            event('pr_comment', prRef, `PR #${pr}: ${pick(r, REVIEWERS).name} commented`, at - (40 - c * 9) * MIN);
          }
        },
        after: (at, agentId, taskId) => {
          for (let c = 0; c < comments; c++) {
            const reviewer = pick(r, REVIEWERS);
            const threadId = `t-${pr}-${c}`;
            const path = r() < 0.2 ? null : pick(r, PATHS);
            h.labels.push({
              prNumber: pr,
              threadId,
              aboutComment: r() < 0.7,
              changedCode: r() < 0.6,
              resolved: r() < 0.8,
              path,
              author: reviewer.name,
              authorIsBot: reviewer.bot,
              agentId,
              taskId,
              answeredAt: iso(at),
            });
            h.replies.push({ prNumber: pr, threadId, commentRef: `c-${pr}-${c}`, sentAt: iso(at) });
            if (r() < 0.3) h.replies.push({ prNumber: pr, threadId, commentRef: `c-${pr}-${c}b`, sentAt: iso(at) });
          }
          if (r() < 0.8) remedy('review', pr, root, agentId, taskId, at);
          if (merges) {
            event('pr_approved', prRef, `PR #${pr} approved`, at + 30 * MIN);
            event('pr_merged', prRef, `PR #${pr} merged`, at + 50 * MIN);
          }
        },
      });
    });
    if (closed) {
      steps.push(
        {
          originRef: issueOriginRef('assess', goal.n),
          title: `Assess #${goal.n}`,
          rule: 'issue-assess',
          cost: [0.25, 0.8],
          minutes: [8, 20],
        },
        {
          originRef: issueOriginRef('retro', goal.n),
          title: `Write up #${goal.n}`,
          rule: 'issue-retro',
          cost: [0.15, 0.45],
          minutes: [5, 12],
          after: (at, agentId, taskId) => {
            if (r() < 0.45) {
              const cause = pick(r, REVIEW_CAUSES);
              h.retroMisses.push({
                id: `rm-${goal.n}`,
                originRef: root,
                cause,
                guard: pick(r, GUARDS),
                path: pick(r, PATHS),
                summary: pick(r, SUMMARIES.review),
                agentId,
                taskId,
                createdAt: iso(at),
              });
            }
            event('issue_closed', root, `Issue #${goal.n} closed`, at + 10 * MIN);
            h.closures.push({ number: goal.n, closedAt: iso(at + 10 * MIN) });
          },
        },
      );
    }

    const slot = (endMs - startMs) / steps.length;
    steps.forEach((step, i) => {
      const at = startMs + i * slot;
      if (at >= now) return;
      step.before?.(at);
      const done = run(r, step, at, slot, null);
      step.after?.(done.endMs, done.agentId, done.taskId);
    });

    function remedy(kind: RemedyKind, pr: number, originRef: string, agentId: string, taskId: string, at: number) {
      h.remedies.push({
        id: `rem-${++seq}`,
        kind,
        originRef,
        prNumber: pr,
        cause: pick(r, kind === 'ci' ? CI_CAUSES : REVIEW_CAUSES),
        guard: pick(r, GUARDS),
        summary: pick(r, SUMMARIES[kind]),
        checks: kind === 'ci' ? [pick(r, ['test (node 22)', 'lint', 'e2e: checkout'])] : [],
        agentId,
        taskId,
        createdAt: iso(at),
        updatedAt: iso(at),
      });
    }
  }

  live(h, now);
  h.readings = readings(h.usage, now);
  h.events.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  h.usage.sort((a, b) => a.at.localeCompare(b.at));
  return h;
}

function live(h: History, now: number): void {
  const seeds: [string, string, string, string, AgentStatus, number, number | null, number][] = [
    ['agent-a1', 'Fix failing CI on PR #412', 'pr:412', 'pr-ci-failing', 'running', 8, null, 0.84],
    ['agent-a2', 'Rebase PR #409 on main', 'pr:409', 'pr-base-update', 'waiting', 4, null, 0.31],
    [
      'agent-a4',
      'Import the distributor’s nightly stock feed (#368)',
      issueOriginRef('root', 368),
      'issue-pickup',
      'waiting',
      35,
      null,
      0.27,
    ],
    [
      'agent-a5',
      'Anonymise customer emails in the analytics export (#399)',
      issueOriginRef('root', 399),
      'issue-pickup',
      'waiting',
      20,
      null,
      0.41,
    ],
    [
      'agent-a0',
      'Order the homepage shelves by last week’s sales (#364)',
      issueOriginRef('root', 364),
      'issue-pickup',
      'done',
      140,
      62,
      2.17,
    ],
  ];
  h.runs.push({
    originRef: issueOriginRef('root', 399),
    issueNumber: 399,
    title: 'Anonymise customer emails in the analytics export',
    body: '',
    labels: ['lubbdubb-watch'],
    linkedPrNumber: null,
    workItemState: 'Active',
    startedAt: iso(now - 3 * HOUR),
    completedAt: null,
    outcome: null,
    dismissedAt: null,
    dismissNote: null,
    updatedAt: iso(now),
  });
  for (const [id, title, originRef, rule, status, startedMins, endedMins, cost] of seeds) {
    const taskId = `task-${id.slice(6)}`;
    const startMs = now - startedMins * MIN;
    const endMs = endedMins === null ? null : now - endedMins * MIN;
    h.tasks.push({
      id: taskId,
      kind: 'code',
      title,
      branch: null,
      originRef,
      originTitle: null,
      originSummary: null,
      dispatchReason: null,
      rule,
      status: status === 'done' ? 'done' : status === 'waiting' ? 'waiting' : 'running',
      agentId: id,
      createdAt: iso(startMs),
      updatedAt: iso(endMs ?? now),
    });
    h.agents.push({
      id,
      taskId,
      status,
      cwd: '/srv/inkwell-books',
      pid: endMs === null ? 4800 : null,
      waitingReason: null,
      sessionId: null,
      startedAt: iso(startMs),
      endedAt: endMs === null ? null : iso(endMs),
      costUsd: cost,
      inputTokens: Math.round(cost * 180_000),
      outputTokens: Math.round(cost * 9_000),
      cacheReadTokens: Math.round(cost * 1_150_000),
      cacheCreationTokens: Math.round(cost * 62_000),
      numTurns: Math.round(cost * 14) + 3,
      steps: null,
      note: null,
      notedAt: null,
      resumedAt: null,
      resumeAttempts: 0,
    });
    const until = endMs ?? now - MIN;
    for (let i = 1; i <= 3; i++) {
      h.usage.push({ agentId: id, costUsd: round2(cost / 3), at: iso(startMs + ((until - startMs) * i) / 3) });
    }
  }
}

function readings(usage: readonly UsageEvent[], now: number): AccountRateLimits[] {
  const stepMs = 15 * MIN;
  const from = now - 4 * DAY;
  const fiveReset = now + 2.2 * HOUR;
  const weekReset = now + 3.4 * DAY;
  const spent = usage.map((u) => ({ at: Date.parse(u.at), cost: u.costUsd }));
  const between = (a: number, b: number): number =>
    spent.reduce((sum, s) => (s.at > a && s.at <= b ? sum + s.cost : sum), 0);
  const blockStart = (t: number): number => fiveReset - Math.ceil((fiveReset - t) / (5 * HOUR)) * 5 * HOUR;
  const weekStart = weekReset - 7 * DAY;
  const times: number[] = [];
  for (let t = from; t <= now; t += stepMs) times.push(t);
  const peak = Math.max(0.5, ...times.map((t) => between(blockStart(t), t)));
  const k5 = 72 / peak;
  const k7 = 46 / Math.max(0.5, between(weekStart, now));
  return times.map((t) => {
    const block = blockStart(t);
    const week = t >= weekStart ? weekStart : weekStart - 7 * DAY;
    return {
      fiveHour: {
        usedPercentage: Math.min(99, Math.round((1 + between(block, t) * k5) * 10) / 10),
        resetsAt: iso(block + 5 * HOUR),
      },
      sevenDay: {
        usedPercentage: Math.min(99, Math.round((2 + between(week, t) * k7) * 10) / 10),
        resetsAt: iso(week + 7 * DAY),
      },
      capturedAt: iso(t),
    };
  });
}

interface Read {
  h: History;
  window: ResolvedWindow;
  since: string;
  now: number;
}

function read(url: URL, now: number): Read {
  const h = buildHistory(now);
  const parsed = InsightsQuery.safeParse({ window: url.searchParams.get('window') ?? undefined });
  const key = parsed.success ? parsed.data.window : '7d';
  const window = resolveWindow(key, now, h.readings.at(-1) ?? null);
  return { h, window, since: sinceOrEpoch(window.since), now };
}

const after = (since: string) => (row: { createdAt: string }) => row.createdAt >= since;

function spendGoals(h: History, agents: readonly Agent[]): ReturnType<typeof buildSpendGoals> {
  return buildSpendGoals({ agents, localRuns: [], tasks: h.tasks, nodes: h.nodes, issues: [], runs: h.runs });
}

function spend(url: URL, now: number): SpendPayload {
  const { h, window, since } = read(url, now);
  return {
    insights: buildSpendInsights({
      agents: h.agents,
      localRuns: [],
      tasks: h.tasks,
      nodes: h.nodes,
      issues: [],
      runs: h.runs,
      costDeltas: h.usage.filter((u) => u.at >= since),
      mergeEvents: h.events.filter((e) => e.kind === 'pr_merged' && e.createdAt >= since),
      window,
      now,
    }),
  };
}

function spendTrend(url: URL, now: number): SpendTrendPayload {
  const { h, window } = read(url, now);
  const since = sinceOrEpoch(trendSince(window));
  return {
    trend: buildSpendTrend({
      goals: spendGoals(h, h.agents).goals,
      closures: h.closures.filter((c) => c.closedAt >= since),
      issues: [],
      agents: h.agents,
      ciEvents: h.events.filter((e) => e.kind === 'pr_ci' && e.createdAt >= since),
      window,
      now,
    }),
  };
}

function reliability(url: URL, now: number): ReliabilityPayload {
  const { h, window, since } = read(url, now);
  return {
    insights: buildReliabilityInsights({
      agents: h.agents,
      tasks: h.tasks,
      ciEvents: h.events.filter((e) => e.kind === 'pr_ci' && e.createdAt >= since),
      window,
      now,
    }),
    remedies: buildRemedyInsights({
      remedies: h.remedies.filter(after(since)),
      retroMisses: h.retroMisses.filter(after(since)),
      returnDispatches: h.tasks.filter((t) => t.createdAt >= since && isReturnOrigin(t.originRef)).map((t) => t.id),
      usageEvents: h.usage.filter((u) => u.at >= since),
    }),
    reviewLabels: buildReviewLabelInsights({
      labels: h.labels.filter((l) => l.answeredAt >= since),
      replies: h.replies.filter((r) => r.sentAt >= since),
      areas: REVIEW_AREAS,
      botAuthors: ['coderabbitai[bot]'],
    }),
    lessons: lessons(now),
  };
}

function lessons(now: number): LessonInsights {
  const at = (days: number): string => iso(now - days * DAY);
  return {
    drafts: [
      {
        id: 'lesson-1',
        groupKey: 'ci/stale_test/test/checkout',
        kind: 'ci',
        cause: 'stale_test',
        causeLabel: CAUSE_COPY.stale_test.label,
        where: 'test (node 22)',
        status: 'adopted',
        fix: 'guard',
        title: 'Snapshot prices from the seed, never literals',
        goals: 4,
        prRef: 'pr:392',
        ticketRef: null,
        createdAt: at(44),
        mergedAt: at(41),
        before: { misses: 4, returns: 11 },
        after: { misses: 1, returns: 12 },
        fromRetros: { before: 1, after: 0 },
        verdict: 'working',
      },
      {
        id: 'lesson-2',
        groupKey: 'review/convention/src/catalogue',
        kind: 'review',
        cause: 'convention',
        causeLabel: CAUSE_COPY.convention.label,
        where: 'src/catalogue/',
        status: 'adopted',
        fix: 'note',
        title: 'One exported component per file in src/catalogue',
        goals: 3,
        prRef: 'pr:402',
        ticketRef: null,
        createdAt: at(11),
        mergedAt: at(9),
        before: { misses: 3, returns: 8 },
        after: null,
        fromRetros: { before: 1, after: null },
        verdict: 'too-early',
      },
      {
        id: 'lesson-3',
        groupKey: 'ci/flake/e2e: checkout',
        kind: 'ci',
        cause: 'flake',
        causeLabel: CAUSE_COPY.flake.label,
        where: 'e2e: checkout',
        status: 'pr-open',
        fix: 'code',
        title: 'Wait on the payment sandbox’s ready probe before the checkout e2e',
        goals: 3,
        prRef: 'pr:437',
        ticketRef: null,
        createdAt: at(1),
        mergedAt: null,
        before: null,
        after: null,
        fromRetros: null,
        verdict: null,
      },
    ],
    adopted: 2,
    working: 1,
    notWorking: 0,
    tooEarly: 1,
  };
}

function allowance(url: URL, now: number): AllowancePayload {
  const { h, window, since } = read(url, now);
  const agents = h.agents.filter((a) => runInWindow(window, a));
  const rollup = spendGoals(h, agents);
  const inWindow = h.readings.filter((r) => r.capturedAt >= since);
  const oldest = inWindow[0] === undefined ? null : Date.parse(inWindow[0].capturedAt);
  const result = buildAllowanceInsights({
    readings: inWindow,
    weekReadings: h.readings.filter((r) => Date.parse(r.capturedAt) >= now - 3 * DAY),
    usageEvents: h.usage.filter((u) => u.at >= since),
    costDeltas: h.usage.filter((u) => u.at >= since),
    agents,
    tasks: h.tasks,
    nodes: h.nodes,
    goals: rollup.goals,
    attribution: rollup.attribution,
    mergeEvents: h.events.filter((e) => e.kind === 'pr_merged' && e.createdAt >= since),
    window: windowView(window, timelineSpan(window, oldest)),
    now,
  });
  const refUrls: Record<string, string> = {};
  for (const goal of result.apportionment.goals) {
    refUrls[goal.originRef] = `https://github.com/inkwell-books/shop/issues/${goal.issueNumber}`;
  }
  return { allowance: result, refUrls };
}

function throughput(url: URL, now: number): ThroughputPayload {
  const { h, window, since } = read(url, now);
  return {
    insights: buildThroughputInsights({
      events: h.events.filter((e) => e.createdAt >= since),
      replies: h.replies.filter((r) => r.sentAt >= since),
      window,
      now,
    }),
  };
}

const FLEET_TOOLS: [string, number][] = [
  ['note_progress', 0.27],
  ['world_read', 0.19],
  ['open_pr', 0.09],
  ['conclude_work', 0.08],
  ['reply_to_review', 0.08],
  ['scratch_append', 0.06],
  ['scratch_read', 0.05],
  ['plan_submit', 0.05],
  ['assess_issue', 0.03],
  ['appraise_issue', 0.03],
  ['retro_submit', 0.03],
  ['conclude_part', 0.03],
  ['escalate', 0.01],
];

const DESKTOP_TOOLS: [string, number][] = [
  ['fleet_status', 0.45],
  ['goal_read', 0.3],
  ['attention_read', 0.15],
  ['escalation_answer', 0.1],
];

function mcpUsage(url: URL, now: number): McpUsagePayload {
  const { h, window } = read(url, now);
  const taskOf = new Map(h.tasks.map((t) => [t.id, t]));
  const runs = h.agents.filter((a) => runInWindow(window, a));
  const perRun = runs.map((a) => {
    const r = rng(a.id.split('').reduce((s, c) => s * 31 + c.charCodeAt(0), 7));
    return { agent: a, calls: r() < 0.06 ? 0 : 2 + Math.floor(r() * 11) };
  });
  const fleetCalls = perRun.reduce((s, p) => s + p.calls, 0);
  const days = Math.max(1, (window.spanMs ?? 60 * DAY) / DAY);
  const desktopCalls = Math.round(days * 9);
  const lastAt = iso(now - 3 * MIN);
  const fleetUsage = (tool: string, share: number, channel: 'fleet' | 'desktop', total: number): McpToolUsage => {
    const calls = Math.max(1, Math.round(total * share));
    const refused = tool === 'plan_submit' ? Math.min(calls, 2) : 0;
    return {
      tool,
      channel,
      naming: channel === 'desktop' ? 'desktop' : (TOOL_NAMING[tool as keyof typeof TOOL_NAMING] ?? 'unknown'),
      calls,
      refused,
      share: round2(share),
      medianMs: tool === 'world_read' ? 420 : 60 + Math.round(share * 900),
      lastCalledAt: lastAt,
      namedInAddendum: TOOL_NAMING[tool as keyof typeof TOOL_NAMING] === 'addendum',
      namedInPrompts: channel === 'desktop' ? 0 : Math.round(runs.length * share * 3),
      argsBytes: calls * (tool === 'plan_submit' ? 4200 : 380),
    };
  };
  const tools = [
    ...FLEET_TOOLS.map(([tool, share]) => fleetUsage(tool, share, 'fleet', fleetCalls)),
    ...DESKTOP_TOOLS.map(([tool, share]) => fleetUsage(tool, share, 'desktop', desktopCalls)),
  ];
  const quiet: McpQuietTool[] = [
    {
      tool: 'raise',
      channel: 'fleet',
      naming: 'retired',
      verdict: 'retired',
      label: 'Retired, and still being called',
      blurb: 'This name was withdrawn. Something is still naming it, and every call to it spends a turn on a refusal.',
      remedy: 'Find the prompt override that names it and take it out. The Setup reading names the file.',
      calls: 2,
      refused: 2,
      namedInAddendum: false,
      namedInPrompts: 2,
      lastCalledAt: iso(now - 2 * DAY),
      lastRefusal: '`raise` was withdrawn; call `escalate` instead.',
    },
    {
      tool: 'discussion_add',
      channel: 'fleet',
      naming: 'point-of-use',
      verdict: 'named-never-called',
      label: 'Named, never reached for',
      blurb:
        'Agents were told about it and none called it. Either the job it does did not come up, or the wording is not landing.',
      remedy: 'Worth a look if the job it does plainly did come up — otherwise this is the tool waiting for its case.',
      calls: 0,
      refused: 0,
      namedInAddendum: false,
      namedInPrompts: 6,
      lastCalledAt: null,
      lastRefusal: null,
    },
    {
      tool: 'job_create',
      channel: 'desktop',
      naming: 'desktop',
      verdict: 'desktop-unused',
      label: 'No desktop session used it',
      blurb:
        'A desktop tool is called by a person at their own keyboard, so zero means nobody ran one — not that anything is wrong.',
      remedy: null,
      calls: 0,
      refused: 0,
      namedInAddendum: false,
      namedInPrompts: 0,
      lastCalledAt: null,
      lastRefusal: null,
    },
  ];
  const silentRuns: McpSilentRun[] = perRun
    .filter((p) => p.calls === 0)
    .slice(0, 8)
    .map(({ agent }) => {
      const task = taskOf.get(agent.taskId);
      const phase = phaseOfTask(task);
      return {
        agentId: agent.id,
        taskId: agent.taskId,
        title: task?.title ?? agent.id,
        originRef: task?.originRef ?? null,
        phase,
        phaseLabel: phaseLabel(phase),
        profile: 'standard',
        status: agent.status,
        endedAt: agent.endedAt,
      };
    });
  const byPhase: McpPhaseUsage[] = PHASE_ORDER.flatMap((phase) => {
    const mine = perRun.filter((p) => phaseOfTask(taskOf.get(p.agent.taskId)) === phase);
    if (mine.length === 0) return [];
    const calls = mine.reduce((s, p) => s + p.calls, 0);
    return [
      {
        phase,
        label: phaseLabel(phase),
        runs: mine.length,
        calls,
        perRun: round2(calls / mine.length),
        silentRuns: mine.filter((p) => p.calls === 0).length,
      },
    ];
  });
  const channels: McpChannelUsage[] = [
    { channel: 'fleet', calls: fleetCalls, refused: 4, toolsAdvertised: 38, toolsCalled: FLEET_TOOLS.length },
    {
      channel: 'desktop',
      calls: desktopCalls,
      refused: 0,
      toolsAdvertised: DESKTOP_TOOL_NAMES.length,
      toolsCalled: DESKTOP_TOOLS.length,
    },
  ];
  const namingTotal = (naming: McpNamingTotal['naming'], label: string, blurb: string): McpNamingTotal => {
    const mine = tools.filter((t) => t.naming === naming);
    const calls = mine.reduce((s, t) => s + t.calls, 0);
    return {
      naming,
      label,
      blurb,
      calls,
      share: round2(calls / Math.max(1, fleetCalls + desktopCalls)),
      tools: mine.length,
      toolsCalled: mine.length,
    };
  };
  const counts = perRun.map((p) => p.calls).sort((a, b) => a - b);
  const insights: McpInsights = {
    window: windowView(window, timelineSpan(window, null)),
    totals: {
      calls: fleetCalls + desktopCalls,
      refused: 4,
      runs: runs.length,
      silentRuns: perRun.filter((p) => p.calls === 0).length,
      callsPerRun: runs.length === 0 ? null : round2(fleetCalls / runs.length),
      medianCallsPerRun: counts.length === 0 ? null : counts[Math.floor(counts.length / 2)]!,
      busiestRunCalls: counts.at(-1) ?? 0,
      medianMs: 140,
      toolsAdvertised: 38 + DESKTOP_TOOL_NAMES.length,
      toolsQuiet: quiet.length,
      toolsRetiredCalled: 1,
      argsBytes: tools.reduce((s, t) => s + t.argsBytes, 0),
      argsCompacted: 3,
    },
    channels,
    tools,
    quiet,
    silentRuns,
    byPhase,
    naming: [
      namingTotal(
        'addendum',
        'Addendum',
        'Named to every agent on every dispatch. Silence here is a broken channel or a prompt that stopped naming it.',
      ),
      namingTotal(
        'point-of-use',
        'Point of use',
        'Named by the prompt that dispatches the work it belongs to. Silence tracks what ran.',
      ),
      namingTotal(
        'desktop',
        'Desktop',
        'The operator’s own channel. Called by a person, so its counts read as usage rather than as fleet behaviour.',
      ),
    ],
    refusals: [
      {
        tool: 'plan_submit',
        channel: 'fleet',
        refused: 2,
        calls: tools.find((t) => t.tool === 'plan_submit')?.calls ?? 2,
        message: 'part "refunds" depends on "payments", which is not a part of this plan',
        at: iso(now - 26 * HOUR),
      },
      {
        tool: 'raise',
        channel: 'fleet',
        refused: 2,
        calls: 2,
        message: '`raise` was withdrawn; call `escalate` instead.',
        at: iso(now - 2 * DAY),
      },
    ],
    allowedToolsOverridden: false,
  };
  return { insights };
}

function phaseOfTask(task: TaskSummary | undefined): McpSilentRun['phase'] {
  const ref = task?.originRef ?? null;
  if (ref === null) return 'other';
  if (/^pr:\d+:ci$/.test(ref)) return 'ci';
  if (ref.startsWith('pr:')) return 'landing';
  if (/:(appraisal|plan)$/.test(ref)) return 'deliberation';
  if (/:(assess|retro)$/.test(ref)) return 'evidence';
  return 'build';
}

const OPERATOR_PER_DAY: Partial<Record<OperatorRow['id'], [number, number, number]>> = {
  escalation: [3.2, 2.9, 0.3],
  'human-task': [0.8, 0.7, 0.1],
  'plan-approval': [1.6, 1.5, 0.2],
  'validation-bench': [1.1, 0.9, 0],
  upgrade: [0.15, 0.1, 0],
  'stack-landing': [0.6, 0.6, 0],
  'plan-amendment': [0, 0.4, 0],
  'plan-abandoned': [0, 0.1, 0],
  'validation-check': [0, 1.8, 0],
  'goal-retired': [0, 0.2, 0],
  'agent-stopped': [0, 0.5, 0],
  'pr-description-written': [0, 0.9, 0],
};

function usage(url: URL, now: number): UsagePayload {
  const { h, window, since } = read(url, now);
  const days = Math.max(0.2, (window.spanMs ?? 60 * DAY) / DAY);
  const built = buildOperatorInsights({
    escalations: [],
    proposals: [],
    humanTasks: [],
    upgrade: { state: 'idle', targetSha: null, requestedAt: null, pausedByDrain: false },
    landings: [],
    plans: [],
    amendments: [],
    checks: [],
    conclusions: [],
    agents: h.agents,
    descriptionsWritten: [],
    costEvents: h.usage.filter((u) => u.at >= since),
    window,
    now,
  });
  const fill = (row: OperatorRow): OperatorRow => {
    const [offered, settled, declined] = OPERATOR_PER_DAY[row.id] ?? [0, 0, 0];
    const n = (v: number) => Math.round(v * days);
    return {
      ...row,
      offered: row.offered === null ? null : Math.max(n(offered), n(settled)),
      settled: n(settled),
      declined: row.declined === null ? null : n(declined),
      openPastWindow: row.kind === 'ask' && offered > 1 ? 1 : 0,
      medianAnswerMs: row.kind === 'ask' && settled > 0 ? Math.round((18 + offered * 9) * MIN) : null,
      parkedCostUsd: row.parkedCostUsd === null ? null : round2(n(settled) * 0.35),
    };
  };
  return {
    insights: { ...built, asks: built.asks.map(fill), acts: built.acts.map(fill) },
    reach: buildSurfaceReach({ rows: reach(now), everLinked: new Set(['goal', 'pr', 'plan', 'retro']), window }),
  };
}

const REACH: [SurfaceReach['subject'], SurfaceReach['place'], [SurfaceReach['verb'], number][]][] = [
  [
    'goal',
    'overview',
    [
      ['view', 14],
      ['expand', 6],
      ['edit', 1],
    ],
  ],
  [
    'pr',
    'prs',
    [
      ['view', 11],
      ['accept', 2],
      ['send', 3],
    ],
  ],
  [
    'plan',
    'overview',
    [
      ['view', 5],
      ['accept', 2],
    ],
  ],
  [
    'escalation',
    'needs',
    [
      ['view', 8],
      ['accept', 5],
      ['defer', 1],
    ],
  ],
  [
    'validation',
    'needs',
    [
      ['view', 4],
      ['accept', 2],
    ],
  ],
  [
    'insights',
    'insights',
    [
      ['view', 6],
      ['filter', 4],
    ],
  ],
  [
    'agent',
    'inflight',
    [
      ['view', 7],
      ['stop', 1],
    ],
  ],
  ['ticket', 'tickets', [['view', 3]]],
  ['retro', 'overview', [['view', 2]]],
  ['feature', 'features', [['view', 2]]],
];

function reach(now: number): SurfaceReach[] {
  const rows: SurfaceReach[] = [];
  for (const [subject, place, verbs] of REACH) {
    const r = rng(subject.length * 131 + place.length);
    for (const [verb, perDay] of verbs) {
      for (let day = 0; day < 30; day++) {
        const count = Math.floor(perDay * (0.5 + r()));
        for (let i = 0; i < count; i++) {
          rows.push({
            subject,
            verb,
            place,
            at: iso(now - day * DAY - r() * DAY),
            arrival: r() < 0.4 ? 'linked' : 'direct',
          });
        }
      }
    }
  }
  return rows;
}

const FLEETS: { fleetId: string; project: string; digestHours: number; stale: boolean; weight: number }[] = [
  { fleetId: 'inkwell-books', project: 'inkwell-books', digestHours: 3, stale: false, weight: 1 },
  { fleetId: 'inkwell-books-eu', project: 'inkwell-books', digestHours: 5, stale: false, weight: 0.6 },
  { fleetId: 'inkwell-warehouse', project: 'warehouse', digestHours: 9, stale: false, weight: 0.8 },
  { fleetId: 'inkwell-marketing', project: 'marketing-site', digestHours: 26 * 24, stale: true, weight: 0.3 },
];

function fleets(now: number): PoolFleetReading[] {
  return FLEETS.map((f) => ({
    fleetId: f.fleetId,
    project: f.project,
    digestAt: iso(now - f.digestHours * HOUR),
    ahead: false,
    seenAt: iso(now - Math.min(f.digestHours, 6) * HOUR),
    stale: f.stale,
  }));
}

function pool(_url: URL, now: number): PoolStatePayload {
  return {
    status: {
      transportId: 'git:inkwell-books/lubbdubb-pool',
      fleetId: 'inkwell-books',
      project: 'inkwell-books',
      canRead: true,
      polledAt: iso(now - 6 * MIN),
      digest: {
        kind: 'digest',
        contentHash: '9c41e0b27d5a',
        publishedAt: iso(now - 3 * HOUR),
        dirty: false,
        checkedAt: iso(now - 6 * MIN),
      },
    },
    fleets: fleets(now),
  };
}

function poolInsights(url: URL, now: number): PoolInsightsPayload {
  const project = url.searchParams.get('project');
  const live = FLEETS.filter((f) => !f.stale && (project === null || f.project === project));
  const weight = live.reduce((s, f) => s + f.weight, 0);
  const days = Array.from({ length: 30 }, (_, i) => iso(now - (29 - i) * DAY).slice(0, 10));
  const row = (key: string, label: string, count: number, costUsd: number | null): PoolRollupRow => ({
    key,
    label,
    count: Math.round(count * weight),
    costUsd: costUsd === null ? null : round2(costUsd * weight),
    fleets: live.length,
    dailyMeanCostUsd: costUsd === null || live.length === 0 ? null : round2((costUsd * weight) / 30 / live.length),
  });
  const phaseCost: [string, number, number][] = [
    ['deliberation', 96, 41.2],
    ['build', 118, 286.5],
    ['ci', 64, 52.8],
    ['landing', 88, 47.1],
    ['evidence', 140, 39.6],
    ['local', 12, 6.4],
    ['job', 9, 11.3],
  ];
  const causes: [RemedyKind, RemedyCause, RemedyGuard, number, number][] = [
    ['ci', 'flake', 'unpreventable', 21, 14.2],
    ['ci', 'stale_test', 'documented', 9, 7.6],
    ['ci', 'missed_gate', 'local_check', 7, 5.1],
    ['review', 'convention', 'undocumented', 14, 9.8],
    ['review', 'missed_requirement', 'documented', 6, 6.9],
  ];
  const usageKeys: (keyof typeof USAGE_COPY)[] = ['goal.view', 'pr.view', 'plan.accept', 'goal.accept', 'pr.accept'];
  const throughputKeys: [string, number][] = [
    ['pr-opened', 61],
    ['pr-merged', 54],
    ['issue-closed', 38],
    ['review-received', 142],
    ['reply-sent', 131],
  ];
  const rollupDays = live.length === 0 ? [] : days;
  return {
    rollup: {
      project,
      fleets: live.map((f) => f.fleetId),
      days: rollupDays,
      byPhase: phaseCost.map(([key, count, cost]) => row(key, phaseLabel(key as McpSilentRun['phase']), count, cost)),
      byCause: causes.map(([kind, cause, guard, count, cost]) =>
        row(
          `${kind}/${cause}/${guard}`,
          `${kind === 'ci' ? 'CI' : 'Review'} · ${CAUSE_COPY[cause].label} · ${GUARD_COPY[guard].label}`,
          count,
          cost,
        ),
      ),
      byCheck:
        project === null
          ? null
          : [
              row('test (node 22)', 'test (node 22)', 18, 13.4),
              row('e2e: checkout', 'e2e: checkout', 11, 12.9),
              row('lint', 'lint', 7, 2.8),
            ],
      unaccounted: row('', 'Unaccounted returns', 6, 4.1),
      unmeasured: row('', 'Unmeasured runs', 3, null),
      byUsage: usageKeys.map((key, i) => row(key, USAGE_COPY[key].label, 120 / (i + 1), null)),
      byThroughput: throughputKeys.map(([key, count]) => row(key, throughputMeasureLabel(key), count, null)),
      byChoice: [],
    },
    trends: trends(now, live),
    projects: [...new Set(FLEETS.map((f) => f.project))].sort(),
    fleets: fleets(now),
    lessons: {
      lessons: [
        {
          fleetId: 'inkwell-warehouse',
          project: 'warehouse',
          kind: 'ci',
          cause: 'flake',
          guards: { documented: 1, undocumented: 3 },
          fix: 'code',
          prUrl: 'https://github.com/inkwell-books/warehouse/pull/218',
          mergedAt: iso(now - 38 * DAY),
          before: { misses: 6, returns: 14 },
          after: { misses: 2, returns: 15 },
          kindCauseLabel: `CI · ${CAUSE_COPY.flake.label}`,
          effectPct: -69,
          companyWide: false,
        },
        {
          fleetId: 'inkwell-books-eu',
          project: 'inkwell-books',
          kind: 'review',
          cause: 'convention',
          guards: { documented: 0, undocumented: 4 },
          fix: 'note',
          prUrl: 'https://github.com/inkwell-books/shop-eu/pull/77',
          mergedAt: iso(now - 12 * DAY),
          before: { misses: 4, returns: 9 },
          after: null,
          kindCauseLabel: `Review · ${CAUSE_COPY.convention.label}`,
          effectPct: null,
          companyWide: false,
        },
      ],
      companyWide: [],
    },
  };
}

function trends(now: number, live: typeof FLEETS): PoolTrends {
  const days = Array.from({ length: 60 }, (_, i) => iso(now - (59 - i) * DAY).slice(0, 10));
  const releaseAt = 42;
  const steps: [string, number, number][] = [
    ['issue-pickup', 3.4, 140],
    ['plan-part', 2.6, 96],
    ['pr-review-comment', 0.72, 118],
    ['pr-ci-failing', 0.88, 74],
    ['issue-plan', 1.1, 52],
  ];
  return {
    windows: { smoothingDays: 7, compareDays: 14, recentDays: 30 },
    days,
    steps:
      live.length === 0
        ? []
        : steps.map(([key, base, runs], s) => {
            const at = (i: number, f: number) =>
              round2(base * f * (1 + 0.08 * Math.sin((i + s * 5) / 4)) * (i >= releaseAt && s < 3 ? 0.84 : 1));
            const series = (f: number) => days.map((_, i) => (i < 6 ? null : at(i, f)));
            const before = round2(base);
            const afterUsd = round2(base * (s < 3 ? 0.84 : 1.02));
            const changePct = Math.round(((afterUsd - before) / before) * 100);
            const verdict = changePct <= -5 ? 'cheaper' : changePct >= 5 ? 'dearer' : 'steady';
            return {
              key,
              label: ruleName(key),
              runs: Math.round(runs * live.reduce((sum, f) => sum + f.weight, 0)),
              fleets: live.length,
              recent: { beforePerRunUsd: before, afterPerRunUsd: afterUsd, changePct, verdict },
              median: series(1),
              lower: series(0.8),
              upper: series(1.22),
              byFleet: live.map((f, i) => ({ fleetId: f.fleetId, perRunUsd: series(0.9 + i * 0.12) })),
              releases: [
                {
                  version: '2.14.0',
                  day: days[releaseAt]!,
                  beforePerRunUsd: before,
                  afterPerRunUsd: afterUsd,
                  changePct,
                  verdict,
                  cheaper: s < 3 ? live.length : 0,
                  dearer: 0,
                  steady: s < 3 ? 0 : live.length,
                  fleets: live.map((f, i) => ({
                    fleetId: f.fleetId,
                    day: days[releaseAt + i]!,
                    beforePerRunUsd: round2(before * (0.9 + i * 0.12)),
                    afterPerRunUsd: round2(afterUsd * (0.9 + i * 0.12)),
                    changePct: changePct + i * 2,
                    verdict,
                  })),
                },
              ],
            };
          }),
  };
}

export const demoInsightsRoutes: DemoRoutes = {
  '/api/spend': spend,
  '/api/spend/trend': spendTrend,
  '/api/reliability': reliability,
  '/api/allowance': allowance,
  '/api/throughput': throughput,
  '/api/mcp/usage': mcpUsage,
  '/api/usage': usage,
  '/api/pool': pool,
  '/api/pool/insights': poolInsights,
};
