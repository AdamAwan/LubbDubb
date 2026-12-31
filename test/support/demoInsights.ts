import type {
  AskKindRow,
  AskReading,
  Finding,
  FindingAction,
  InsightsPage,
  KindWeek,
  PoolInsights,
  StackPoint,
  StageHolder,
  StageKey,
  StageTimes,
  TrendPoint,
  Vital,
} from '../../src/types.js';
import type { InsightsPagePayload } from '../../src/wire.js';
import type { DemoRoutes } from './demoRoutes.js';
import { tagFinding } from '../../src/insights/questions.js';

// → docs/spec/development.md#the-hosted-demo

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

const iso = (ms: number): string => new Date(ms).toISOString();

function weeks(now: number): string[] {
  return Array.from({ length: 12 }, (_, i) => iso(now - (12 - i) * WEEK));
}

function line(starts: readonly string[], values: readonly (number | null)[], counts: readonly number[]): TrendPoint[] {
  return starts.map((weekStart, i) => ({ weekStart, value: values[i] ?? null, count: counts[i] ?? 0 }));
}

function stacks(starts: readonly string[], rows: readonly Record<string, number>[]): StackPoint[] {
  return starts.map((weekStart, i) => ({ weekStart, parts: rows[i] ?? {} }));
}

const h = (hours: number): number => Math.round(hours * HOUR);

function act(kind: FindingAction['kind'], label: string, extra: Partial<FindingAction> = {}): FindingAction {
  const goal = extra.goal ?? null;
  const configTab = extra.configTab ?? null;
  const id = goal !== null ? `${kind}:${goal}` : configTab !== null ? `${kind}:${configTab}` : kind;
  return { id, kind, label, goal, configTab, ticket: extra.ticket ?? null };
}

/** The mockup's findings, filed by LubbDubb, one judged by its module's supervisor. */
function demoFindings(): Finding[] {
  const findings: Finding[] = [
    {
      subject: 'asks',
      goal: null,
      lines: [
        {
          check: 'ask_wait',
          filedBy: 'lubbdubb',
          filer: null,
          sentence: 'Asks wait on you 1.9 times as long as the week before.',
          detail: 'Median 3h 10m, was 1h 40m. 4 workers sat parked 9h in all.',
          goals: [],
        },
      ],
      cost: { agentMs: h(9), costUsd: null, kind: 'parked', note: '5 asks open' },
      actions: [act('needs_you', 'Answer 5 asks')],
      acted: null,
    },
    {
      subject: 'goal:412',
      goal: 412,
      lines: [
        {
          check: 'goal_over_rank',
          filedBy: 'lubbdubb',
          filer: null,
          sentence: 'Holds 31% of agent time; it is ranked 6th.',
          detail: 'A goal ranked 2nd held 11%.',
          goals: [405],
        },
      ],
      cost: { agentMs: h(9), costUsd: 58, kind: 'agent', note: null },
      actions: [act('put_first', 'Put first', { goal: 405 }), act('pause', 'Pause', { goal: 412 })],
      acted: null,
    },
    {
      subject: 'module:billing',
      goal: null,
      lines: [
        {
          check: 'module_bugs',
          filedBy: 'lubbdubb',
          filer: null,
          sentence: 'Bug fixes in billing rose from 2h to 7h.',
          detail: '4 bug goals this week.',
          goals: [410, 414, 417, 419],
        },
        {
          check: 'module_bugs',
          filedBy: 'module',
          filer: { name: 'module billing', goal: null },
          sentence:
            'Three of the four fixes patch the same retry path in the payment client, which the module document ' +
            'says nothing about. One goal to settle how a failed charge is retried would stop the next ones.',
          detail: null,
          goals: [],
        },
      ],
      cost: { agentMs: h(7), costUsd: 29, kind: 'agent', note: null },
      actions: [
        act('open_goal', 'Open a goal to clean up billing', {
          ticket: { title: "Clean up the code behind billing's bug fixes", body: 'Filed from Insights by LubbDubb.' },
        }),
      ],
      acted: null,
    },
    {
      subject: 'gap:customer',
      goal: null,
      lines: [
        {
          check: 'gap_repeats',
          filedBy: 'lubbdubb',
          filer: null,
          sentence:
            '3 questions reached you this week for want of the same thing: customer. Most should have come from: customer-call.',
          detail:
            'Which customers get the export first · Whether the reseller sees its customers’ invoices · Who owns the SSO tenant',
          goals: [412, 410, 398],
        },
      ],
      cost: { agentMs: 0, costUsd: null, kind: 'agent', note: '3 questions' },
      actions: [
        act('open_goal', 'Open a goal to connect the customer-call', {
          ticket: { title: 'Let the fleet read the customer-call', body: 'Filed from Insights by LubbDubb.' },
        }),
      ],
      acted: null,
    },
    {
      subject: 'allowance',
      goal: null,
      lines: [
        {
          check: 'allowance',
          filedBy: 'lubbdubb',
          filer: null,
          sentence: 'The weekly allowance runs out 45h before its reset.',
          detail: 'At this pace the fleet stands idle until it resets.',
          goals: [],
        },
      ],
      cost: { agentMs: h(43), costUsd: null, kind: 'at_risk', note: 'idle fleet' },
      actions: [
        act('pause', 'Hold the lowest rank (12th)', { goal: 421 }),
        act('setup', 'Choose a cheaper model', { configTab: 'values' }),
      ],
      acted: null,
    },
    {
      subject: 'shipped:unchecked',
      goal: null,
      lines: [
        {
          check: 'shipped_unchecked',
          filedBy: 'lubbdubb',
          filer: null,
          sentence: '3 shipped goals have nothing to show they work.',
          detail: 'No test or watch reading since the merge: #398, #412, #420. The longest has been due 2 days.',
          goals: [398, 412, 420],
        },
      ],
      cost: { agentMs: h(6), costUsd: null, kind: 'agent', note: '3 unchecked' },
      actions: [
        act('proof', 'Open its Validate pane', { goal: 398 }),
        act('proof', 'Open its Validate pane', { goal: 412 }),
      ],
      acted: null,
    },
    {
      subject: 'advice:feature:story_change',
      goal: null,
      lines: [
        {
          check: 'advice_declined',
          filedBy: 'lubbdubb',
          filer: null,
          sentence: "Feature supervisors' story changes were turned down 10 of 14 times.",
          detail: '8 declined, 2 left a week unanswered, 4 accepted.',
          goals: [],
        },
      ],
      cost: { agentMs: 0, costUsd: null, kind: 'agent', note: '10 turned down' },
      actions: [
        act('open_goal', 'Open a goal to find what they lack', {
          ticket: {
            title: "Find what feature supervisors' story changes are missing",
            body: 'Filed from Insights by LubbDubb.',
          },
        }),
      ],
      acted: null,
    },
  ];
  return findings.sort((a, b) => b.cost.agentMs - a.cost.agentMs);
}

function kindWeek(
  shipped: number,
  clean: number,
  hours: number,
  costUsd: number,
  asksSettled: number,
  asksSuggested: number,
  asksTaken: number,
): KindWeek {
  return {
    shipped,
    clean,
    agentMsPerShipped: h(hours),
    costPerShippedUsd: costUsd,
    asksSettled,
    asksSuggested,
    asksTaken,
  };
}

function day(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

const STAGE_HOURS: [StageKey, StageHolder, number, number, number][] = [
  ['queued', 'queued', 6, 5.67, 19],
  ['building', 'agent', 2.5, 2.7, 4.3],
  ['asks', 'you', 3.5, 3.1, 11],
  ['checks', 'machines', 0.9, 0.83, 2.7],
  ['fixing', 'agent', 0.4, 0.4, 1.1],
  ['description', 'you', 2.4, 2.2, 8],
  ['review', 'you', 5.2, 4.5, 22],
  ['deploy', 'machines', 9.7, 6.25, 26],
  ['after_merge', 'agent', 0.6, 0.67, 1.5],
];

function demoStageTimes(starts: readonly string[]): StageTimes {
  const sum = (holder: StageHolder | null, col: 2 | 3): number =>
    STAGE_HOURS.reduce((n, s) => (holder === null || s[1] === holder ? n + s[col] : n), 0);
  const vitalOf = (now: number, before: number): Vital<number> => ({
    now: h(now),
    before: h(before),
    worse: now > before * 1.25,
  });
  const holders: StageHolder[] = ['you', 'machines', 'queued', 'agent'];
  return {
    goals: 14,
    totalMs: vitalOf(sum(null, 2), sum(null, 3)),
    stages: STAGE_HOURS.map(([stage, holder, now, before, slow]) => ({
      stage,
      holder,
      ms: vitalOf(now, before),
      slowMs: h(slow),
    })),
    holders: holders.map((holder) => ({ holder, ms: vitalOf(sum(holder, 2), sum(holder, 3)) })),
    weeks: starts.map((w, i) => ({
      weekStart: w,
      count: i === 0 ? 2 : 6 + i,
      parts:
        i === 0
          ? null
          : { you: h(9 + i * 0.15), machines: h(6 + (i > 6 ? (i - 6) * 0.7 : 0)), queued: h(5.5), agent: h(3.3) },
    })),
  };
}

/** The week the mockup draws: an expensive goal ranked low, asks waiting longer, rework rising. */
export function demoInsightsPage(now: number): InsightsPage {
  const starts = weeks(now);
  const goalMedian = [6.5, 6.2, 6.6, 6.0, 5.9, 6.0, 5.5, 5.6, 5.3, 5.1, 5.05, 4.33];
  const merged = [2, 2, 3, 4, 5, 3, 6, 7, 8, 9, 10, 11];
  const clean = [null, null, 0.4, 0.45, null, 0.5, 0.52, 0.55, 0.6, 0.57, 0.58, 0.64];
  const waits = [1.4, 1.6, 1.3, 1.5, 1.45, 1.7, 1.4, 1.6, 1.75, 1.5, 1.67, 3.17];
  return {
    window: { from: iso(now - WEEK), to: iso(now) },
    before: { from: iso(now - 2 * WEEK), to: iso(now - WEEK) },
    countedAt: iso(now - 2 * MINUTE),
    vitals: {
      askWaitMs: { now: h(3.17), before: h(1.67), worse: true, oldestOpenMs: h(19), answered: 14 },
      allowanceRunsOut: {
        now: iso(now + 2 * DAY + 3 * HOUR),
        before: null,
        worse: true,
        resetsAt: iso(now + 4 * DAY),
        beforeReset: true,
      },
      mergedClean: { now: 7 / 11, before: 0.58, worse: false, clean: 7, merged: 11 },
      agentMsPerShippedGoal: { now: h(4.33), before: h(5.08), worse: false, costUsd: 11, shipped: 11 },
      shippedChecked: { now: 5 / 8, before: 8 / 9, worse: true, checked: 5, due: 8 },
    },
    findings: demoFindings().map(tagFinding),
    rightWork: {
      trace: 'read',
      readAt: iso(now - 3 * HOUR),
      goalMs: h(29),
      traced: 0.62,
      top: 0.52,
      untraced: [
        { goal: 412, title: 'Export to CSV', rank: 6, agentMs: h(9), costUsd: 37 },
        { goal: 421, title: 'Tidy the job runner', rank: 12, agentMs: h(2), costUsd: 8 },
      ],
    },
    kinds: [
      {
        kind: 'feature',
        now: kindWeek(6, 3, 5.6, 14, 9, 7, 4),
        before: kindWeek(5, 3, 6.1, 15, 8, 6, 4),
      },
      {
        kind: 'bug',
        now: kindWeek(4, 3, 3.1, 8, 6, 6, 6),
        before: kindWeek(3, 2, 3.4, 9, 5, 5, 4),
      },
      {
        kind: 'tech_debt',
        now: kindWeek(1, 1, 2.2, 5, 1, 1, 1),
        before: kindWeek(2, 2, 2.0, 5, 3, 3, 3),
      },
    ],
    labels: [
      {
        question: 'send_back',
        name: 'copy-text',
        ask: 'provisional',
        foldsInto: 'incomplete',
        line: 'The wording on the screen was not what the ticket asked for.',
        proposedBy: 'supervisor of #412',
        uses: 4,
        lastUsedAt: iso(now - 2 * DAY),
        folds: ['misread', 'incomplete', 'broken', 'convention', 'proof', 'quality', 'other'],
      },
      {
        question: 'gap',
        name: 'pricing',
        ask: 'unused',
        foldsInto: 'decision',
        line: 'The price of a plan was not on the ticket.',
        proposedBy: 'feature #401',
        uses: 2,
        lastUsedAt: iso(now - 41 * DAY),
        folds: ['requirement', 'decision', 'customer', 'constraint', 'access', 'test-data', 'design', 'other'],
      },
    ],
    time: demoStageTimes(starts),
    effort: {
      total: { agentMs: h(45), costUsd: 187 },
      byGoal: [
        { goal: 412, title: 'Export to CSV', rank: 6, flagged: false, agentMs: h(14), costUsd: 58 },
        { goal: 398, title: 'Login with SSO', rank: 1, flagged: true, agentMs: h(6), costUsd: 24 },
        { goal: 405, title: 'Search the catalogue', rank: 2, flagged: false, agentMs: h(5), costUsd: 21 },
        { goal: 410, title: 'Invoice reminders', rank: 3, flagged: false, agentMs: h(4), costUsd: 17 },
      ],
      rest: { goals: 8, agentMs: h(16), costUsd: 67 },
      byModule: [
        { module: 'billing', agentMs: h(21), costUsd: 88 },
        { module: 'reports', agentMs: h(13), costUsd: 54 },
        { module: 'auth', agentMs: h(6), costUsd: 24 },
        { module: null, agentMs: h(5), costUsd: 21 },
      ],
      byKind: [
        { kind: 'feature', agentMs: h(24), costUsd: 99 },
        { kind: 'bug', agentMs: h(11), costUsd: 46 },
        { kind: 'tech_debt', agentMs: h(5), costUsd: 21 },
        { kind: 'rework', agentMs: h(10), costUsd: 42 },
      ],
      fallbackMs: h(2),
    },
    layers: {
      layers: [
        { layer: 'workers', costUsd: 187, costBeforeUsd: 171 },
        { layer: 'goal', costUsd: 42.1, costBeforeUsd: 38.4 },
        { layer: 'feature', costUsd: 18.6, costBeforeUsd: 11.2 },
        { layer: 'module', costUsd: 9.4, costBeforeUsd: 9.9 },
        { layer: 'fleet', costUsd: 6.3, costBeforeUsd: 5.8 },
        { layer: 'other', costUsd: 4.2, costBeforeUsd: 4 },
      ],
      overhead: 80.6 / 187,
      overheadBefore: 69.3 / 171,
      goals: [
        { goal: 398, workerUsd: 24, supervisorUsd: 26.4, ratio: 26.4 / 24 },
        { goal: 410, workerUsd: 17, supervisorUsd: 5.2, ratio: 5.2 / 17 },
        { goal: 412, workerUsd: 58, supervisorUsd: 10.5, ratio: 10.5 / 58 },
      ],
    },
    supervisors: [
      {
        level: 'goal',
        supervisors: 6,
        wakes: 84,
        acted: 61,
        failed: 1,
        costUsd: 42.1,
        costBeforeUsd: 38.4,
        idleCostUsd: 7.9,
        costPerActUsd: 0.69,
        filed: 0,
      },
      {
        level: 'feature',
        supervisors: 3,
        wakes: 22,
        acted: 9,
        failed: 0,
        costUsd: 18.6,
        costBeforeUsd: 11.2,
        idleCostUsd: 9.8,
        costPerActUsd: 2.07,
        filed: 2,
      },
      {
        level: 'module',
        supervisors: 2,
        wakes: 9,
        acted: 2,
        failed: 0,
        costUsd: 9.4,
        costBeforeUsd: 9.9,
        idleCostUsd: 7.1,
        costPerActUsd: 4.7,
        filed: 1,
      },
      {
        level: 'fleet',
        supervisors: 1,
        wakes: 14,
        acted: 8,
        failed: 0,
        costUsd: 6.3,
        costBeforeUsd: 5.8,
        idleCostUsd: 2.4,
        costPerActUsd: 0.79,
        filed: 3,
      },
    ],
    owners: {
      now: {
        goals: 6,
        underFeature: 4,
        answered: 5,
        passedUp: 1,
        forwarded: 2,
        open: 0,
        endorsed: 3,
        sentBack: 1,
        concerns: 2,
        unreviewed: 0,
        undeclared: 1,
        aligned: 2,
        misaligned: 1,
        unchecked: 0,
        departures: 1,
      },
      before: {
        goals: 5,
        underFeature: 3,
        answered: 2,
        passedUp: 0,
        forwarded: 4,
        open: 0,
        endorsed: 2,
        sentBack: 0,
        concerns: 0,
        unreviewed: 1,
        undeclared: 0,
        aligned: 1,
        misaligned: 0,
        unchecked: 1,
        departures: 0,
      },
    },
    advice: {
      byKind: [
        { kind: 'story_change', accepted: 4, declined: 8, stale: 2, before: { accepted: 6, declined: 3, stale: 1 } },
        { kind: 'doc_change', accepted: 4, declined: 2, stale: 0, before: { accepted: 3, declined: 2, stale: 0 } },
        { kind: 'proof_plan', accepted: 9, declined: 2, stale: 0, before: { accepted: 7, declined: 2, stale: 0 } },
        { kind: 'recommendation', accepted: 11, declined: 2, stale: 1, before: { accepted: 9, declined: 3, stale: 0 } },
      ],
      byLevel: [
        { level: 'fleet', accepted: 5, declined: 1, stale: 0 },
        { level: 'module', accepted: 6, declined: 3, stale: 0 },
        { level: 'feature', accepted: 6, declined: 9, stale: 2 },
        { level: 'goal', accepted: 11, declined: 1, stale: 1 },
      ],
    },
    asks: {
      kinds: [
        askKind('plan', 'Plan', 31, 31, 27, 'mostly_taken', 400, 1680, 3, 2940),
        askKind('close_out', 'Close-out', 14, 0, 0, null, 250, 1320, 2, 540),
        askKind('validate', 'Run checks', 22, 0, 0, null, 185, 840, 1, 180),
        askKind('supervisor:card', 'Supervisor card', 48, 41, 38, 'maybe_skip', 48, 300, 4, 80),
        askKind('supervisor:story_change', 'Story change', 12, 12, 5, 'worth_asking', 35, 160, 0, null),
      ],
      slowest: [
        {
          label: 'Plan',
          title: 'plan issue:412',
          goal: 412,
          raisedAt: iso(now - 4 * DAY),
          waitedMs: 33 * HOUR,
          open: false,
          clues: [
            { kind: 'others_open', count: 5 },
            { kind: 'long', words: 620 },
          ],
        },
        {
          label: 'Close-out',
          title: 'Close out the export goal',
          goal: 398,
          raisedAt: iso(now - 2 * DAY),
          waitedMs: 22 * HOUR,
          open: true,
          clues: [{ kind: 'others_open', count: 4 }],
        },
        {
          label: 'Supervisor card',
          title: 'Should an empty account export an empty file?',
          goal: 405,
          raisedAt: iso(now - 3 * DAY),
          waitedMs: 5 * HOUR,
          open: false,
          clues: [{ kind: 'no_recommendation' }],
        },
      ],
    },
    triage: {
      window: { from: iso(now - 2 * WEEK), to: iso(now) },
      inside: 8,
      outside: 6,
      unaimed: 3,
      before: { inside: 11, outside: 2 },
      outsideByArea: [
        { label: 'src/billing', count: 3 },
        { label: 'src/webhooks', count: 2 },
        { label: 'web', count: 1 },
      ],
    },
    prototype: {
      with: {
        plans: 4,
        parts: 11,
        planMs: 38 * 60_000,
        buildMs: 52 * 60_000,
        reviewRounds: 0.6,
        failedCi: 0.8,
        interfaceChanges: 1.5,
      },
      without: {
        plans: 9,
        parts: 26,
        planMs: 14 * 60_000,
        buildMs: 81 * 60_000,
        reviewRounds: 1.4,
        failedCi: 2.1,
        interfaceChanges: 0,
      },
    },
    reviewSplit: {
      window: { from: iso(now - 2 * WEEK), to: iso(now) },
      pickyKinds: ['naming', 'style', 'docs'],
      people: {
        total: 34,
        picky: 19,
        before: { total: 41, picky: 28 },
        labels: [
          { label: 'naming', count: 9 },
          { label: 'style', count: 7 },
          { label: 'bug', count: 5 },
          { label: 'design', count: 4 },
          { label: 'docs', count: 3 },
          { label: 'scope', count: 2 },
          { label: 'tests', count: 2 },
          { label: 'performance', count: 1 },
          { label: 'security', count: 1 },
        ],
      },
      bots: {
        total: 50,
        known: 31,
        before: { total: 46, known: 24 },
        labels: [
          { label: 'bug', count: 18 },
          { label: 'tests', count: 12 },
          { label: 'design', count: 6 },
          { label: 'naming', count: 4 },
          { label: 'style', count: 3 },
          { label: 'docs', count: 2 },
          { label: 'scope', count: 2 },
          { label: 'security', count: 2 },
          { label: 'performance', count: 1 },
        ],
        sources: [
          { label: 'module-doc', count: 14 },
          { label: 'test', count: 11 },
          { label: 'plan', count: 6 },
        ],
      },
    },
    trends: {
      agentMsPerShippedGoal: {
        verdict: 'better',
        spread: 'converging',
        since: null,
        points: starts.map((weekStart, i) => ({
          weekStart,
          value: merged[i]! < 3 ? null : h(goalMedian[i]!),
          count: merged[i]!,
          p25: merged[i]! < 3 ? null : h(goalMedian[i]! * 0.65),
          p75: merged[i]! < 3 ? null : h(goalMedian[i]! * (1.9 - i * 0.05)),
          costUsd: merged[i]! < 3 ? null : Math.round(goalMedian[i]! * 2.6),
        })),
      },
      mergedClean: { verdict: 'better', since: starts[2]!, points: line(starts, clean, merged) },
      askWaitMs: {
        verdict: 'worse',
        since: null,
        points: line(
          starts,
          waits.map((v) => h(v)),
          waits.map((_, i) => 9 + (i % 4)),
        ),
      },
      reviewComments: {
        verdict: 'worse',
        since: null,
        points: line(
          starts,
          starts.map((_, i) => h(5 + i * 0.4)),
          starts.map(() => 0),
        ),
        stacks: stacks(
          starts,
          starts.map((_, i) => ({
            'naming · person': h(3 + i * 0.35),
            'tests · person': h(1 + (i % 3) * 0.2),
            'bug · bot': h(1 + (i % 2) * 0.2),
            'area: other · person': h(0.7),
          })),
        ),
        threadsPerMerge: line(
          starts,
          starts.map((_, i) => 1.4 + i * 0.06),
          merged,
        ),
      },
      effortByKind: {
        verdict: 'steady',
        stacks: stacks(
          starts,
          starts.map((_, i) => ({ feature: 70 - i * 1.4, bug: 20 + i * 0.3, rework: 10 + i * 1.1 })),
        ),
      },
    },
    faults: [
      demoFault(
        'provider.rate-limit',
        'Rate limited',
        38,
        now - 2 * 3_600_000,
        'listing PR checks failed: API rate limit exceeded',
      ),
      demoFault(
        'agent.auth',
        'Not signed in, or the credentials were refused',
        6,
        now - 26 * 3_600_000,
        'claude is not logged in',
      ),
      demoFault(
        'cycle.push-rejected',
        'A push was rejected: the branch moved',
        5,
        now - 3 * 86_400_000,
        'pushing issue/31 failed: non-fast-forward',
      ),
    ],
    usage: [
      demoUse('plan', 'Plan', 41, now - 3_600_000),
      demoUse('goal', 'Goal', 33, now - 2 * 3_600_000),
      demoUse('pr-description', 'PR description', 12, now - 2 * 86_400_000),
      demoUse('insights', 'Insights', 3, now - 5 * 86_400_000),
      demoUse('inbox', 'Inbox', 0, null),
    ],
    fine: [
      {
        key: 'unreachable_tool',
        line: 'A tool the fleet calls being refused more than half the time.',
        question: 'capacity',
      },
      { key: 'review_kind', line: 'One kind of review comment rising three weeks running.', question: 'done_right' },
      {
        key: 'shipped_not_holding',
        line: 'Goals merged in the last fortnight being sent back or reopened.',
        question: 'done_right',
      },
    ],
    beforeAfter: [
      {
        id: 1,
        subject: 'gap:customer',
        status: 'open',
        line:
          `Since add it to the ticket template on ${day(now - 9 * DAY)}: 0 questions vs 4 questions the week before, ` +
          '5 goals counted since.',
        owner: 'the fleet supervisor',
        endsAt: iso(now + 5 * DAY),
        note: null,
      },
    ],
    records: [
      {
        key: 'agent-runs',
        title: 'Agent runs',
        columns: ['Goal', 'Kind', 'Agent time (min)', 'Cost (USD)'],
        rows: [
          ['#412', 'rework', 312, 21.4],
          ['#412', 'feature', 528, 36.6],
          ['#398', 'feature', 360, 24.1],
          ['#405', 'feature', 300, 20.8],
          ['#410', 'bug', 240, 17.2],
          [null, 'feature', 45, null],
        ],
      },
      {
        key: 'asks',
        title: 'Asks',
        columns: ['Raised', 'Answered', 'Wait (min)'],
        rows: [
          [iso(now - 5 * DAY), iso(now - 5 * DAY + h(2)), 120],
          [iso(now - 3 * DAY), iso(now - 3 * DAY + h(4)), 240],
          [iso(now - 19 * HOUR), null, null],
        ],
      },
      {
        key: 'send-backs',
        title: 'Send-backs',
        columns: ['Goal', 'Kind', 'Label', 'Line'],
        rows: [
          ['#412', 'review', 'incomplete', 'The export dropped the header row.'],
          ['#412', 'verdict', 'copy-text', 'Dates were written in local time.'],
        ],
      },
    ],
  };
}

function demoFault(code: string, label: string, times: number, at: number, example: string) {
  return { code, label, times, lastAt: iso(at), example };
}

function demoUse(subject: string, label: string, uses: number, at: number | null) {
  return { subject, label, uses, lastAt: at === null ? null : iso(at) };
}

const insights = (_url: URL, now: number): InsightsPagePayload => ({
  page: demoInsightsPage(now),
  pool: demoPoolInsights(),
});

export const demoInsightsRoutes: DemoRoutes = {
  '/api/insights': insights,
};

function askKind(
  key: string,
  label: string,
  settled: number,
  suggested: number,
  taken: number,
  reading: AskReading | null,
  medianMin: number,
  slowMin: number,
  open: number,
  oldestOpenMin: number | null,
): AskKindRow {
  const min = MINUTE;
  return {
    key,
    label,
    settled,
    suggested,
    taken,
    reading,
    medianMs: medianMin * min,
    slowMs: slowMin * min,
    open,
    oldestOpenMs: oldestOpenMin === null ? null : oldestOpenMin * min,
  };
}

function spread(median: number | null, low: number | null, high: number | null, fleets: number, you: number | null) {
  return { median, low, high, fleets, you };
}

/** Nine fleets on four projects, the mockup's numbers. */
function demoPoolInsights(): PoolInsights {
  const fault = (code: string, label: string, times: number, fleets: number, you: number) => ({
    code,
    label,
    times,
    fleets,
    you,
  });
  const feature = (subject: string, label: string, uses: number, fleets: number, you: number) => ({
    subject,
    label,
    uses,
    fleets,
    you,
  });
  return {
    fleetId: 'adam@lubbdubb',
    fleets: 9,
    projects: 4,
    behind: 1,
    ahead: 0,
    stale: 0,
    vitals: {
      askWaitMs: spread(110 * MINUTE, 40 * MINUTE, 6 * HOUR, 9, 190 * MINUTE),
      mergedClean: { part: 104, whole: 153, fleets: 9, you: { part: 12, whole: 17 } },
      agentMsPerShippedGoal: spread(108 * MINUTE, 50 * MINUTE, 4 * HOUR, 9, 125 * MINUTE),
      costPerShippedGoalUsd: spread(12.6, 6.1, 31.2, 9, 14.2),
      shippedChecked: { part: 61, whole: 97, fleets: 8, you: { part: 9, whole: 12 } },
      runsOut: { part: 3, whole: 9, fleets: 9, you: { part: 1, whole: 1 } },
    },
    faults: [
      fault('provider.rate-limit', 'Rate limited', 214, 8, 38),
      fault('agent.auth', 'Not signed in, or the credentials were refused', 47, 7, 6),
      fault('cycle.push-rejected', 'A push was rejected: the branch moved', 29, 4, 5),
      fault('provider.network', 'Could not reach the host', 18, 3, 0),
      fault('cycle.other', 'Not yet given a code', 12, 1, 0),
    ],
    features: [
      feature('plan', 'Plan', 388, 9, 41),
      feature('goal', 'Goal', 301, 9, 33),
      feature('pr-description', 'PR description', 74, 6, 12),
      feature('insights', 'Insights', 19, 4, 3),
      feature('inbox', 'Inbox', 2, 1, 0),
      feature('standup', 'Standup', 0, 0, 0),
    ],
    asks: [
      {
        key: 'supervisor:proof_plan',
        label: 'Proof plan',
        settled: 83,
        suggested: 80,
        taken: 73,
        wait: spread(190 * MINUTE, 40 * MINUTE, 9 * HOUR, 8, 4 * HOUR),
        you: { settled: 9, suggested: 9, taken: 8 },
      },
      {
        key: 'supervisor:card',
        label: 'Supervisor card',
        settled: 176,
        suggested: 150,
        taken: 107,
        wait: spread(80 * MINUTE, 20 * MINUTE, 5 * HOUR, 9, 100 * MINUTE),
        you: { settled: 19, suggested: 16, taken: 11 },
      },
    ],
    supervisors: [
      {
        level: 'goal',
        fleets: 9,
        wakes: 1840,
        acted: 1490,
        costUsd: 402,
        idleCostUsd: 76,
        you: { wakes: 212, acted: 165, costUsd: 48.1, idleCostUsd: 10.6 },
      },
      {
        level: 'feature',
        fleets: 6,
        wakes: 470,
        acted: 291,
        costUsd: 151,
        idleCostUsd: 57,
        you: { wakes: 61, acted: 36, costUsd: 19.6, idleCostUsd: 8 },
      },
    ],
    spend: [
      { phase: 'build', label: 'Build', costUsd: 1840, runs: 610, you: 212 },
      { phase: 'deliberation', label: 'Deliberation', costUsd: 957, runs: 402, you: 97 },
      { phase: 'ci', label: 'CI', costUsd: 644, runs: 233, you: 64 },
    ],
    unmeasured: 41,
  };
}
