import { appErrorKey } from '../../src/appErrors/key.js';
import type {
  AppErrorDetail,
  AppErrorGroup,
  AppErrorLink,
  AppErrorOnGoal,
  AppErrorRead,
  AppErrorState,
  AppErrorTracker,
  AppErrorTriage,
  AssessedBotPr,
  BotPrOutcome,
  BotPrRisk,
  DependencyUpdate,
  HandledAction,
} from '../../src/types.js';
import type {
  AppErrorBandView,
  AppErrorEnvironmentView,
  AppErrorGroupView,
  AppErrorsPayload,
  BotPrsPayload,
  GuidancePayload,
  StepInsPayload,
  HandledPayload,
} from '../../src/wire.js';
import type { DemoRoutes } from './demoRoutes.js';

// → docs/spec/development.md#the-hosted-demo

const PROJECT = 'inkwell-books';
const REPO = 'https://github.com/inkwell-books/shop';
const DAY_MS = 86_400_000;

const at = (now: number, mins: number): string => new Date(now - mins * 60_000).toISOString();

const RISK_RUN = 'risk-run-7f3a';

interface BotSeed {
  number: number;
  title: string;
  author: string;
  ciStatus: AssessedBotPr['ciStatus'];
  ageMins: number;
  update: DependencyUpdate;
  reviewing?: boolean;
  risk?: Pick<BotPrRisk, 'risk' | 'summary'> | 'stale';
  outcome?: Omit<BotPrOutcome, 'prNumber' | 'headSha' | 'recordedAt'> & { mins: number };
}

const BOT_SEEDS: readonly BotSeed[] = [
  {
    number: 418,
    title: 'Update dependency dotenv to v17',
    author: 'Renovate Bot',
    ciStatus: 'failing',
    ageMins: 60 * 30,
    update: { kind: 'major', packageName: 'dotenv', from: '16.4.7', to: '17.2.1' },
    reviewing: true,
    risk: {
      risk: 'high',
      summary:
        'v17 logs a banner on every config() call and no longer reads `.env.local` implicitly; the shop’s boot ' +
        'script relies on the second, so staging would start without its payment provider keys.',
    },
    outcome: {
      outcome: 'intended-break',
      summary:
        'The suite fails because `.env.local` is no longer loaded by default. Passing `path: [".env.local", ".env"]` ' +
        'restores it; that is a deliberate change upstream, not a bug, and wants a decision on where config lives.',
      upstreamUrl: 'https://github.com/motdotla/dotenv/releases/tag/v17.0.0',
      fixedIn: null,
      mins: 60 * 20,
    },
  },
  {
    number: 427,
    title: 'Update dependency stripe to v18',
    author: 'Renovate Bot',
    ciStatus: 'passing',
    ageMins: 60 * 52,
    update: { kind: 'major', packageName: 'stripe', from: '17.7.0', to: '18.0.0' },
    risk: {
      risk: 'medium',
      summary:
        'Pins the API version to 2025-03-31, which renames `payment_intent.charges` — refunds read it in two places. ' +
        'The build passes because the refund tests stub the client.',
    },
  },
  {
    number: 428,
    title: 'Update dependency @tanstack/react-query to v5.62.3',
    author: 'Renovate Bot',
    ciStatus: 'passing',
    ageMins: 60 * 9,
    update: { kind: 'minor', packageName: '@tanstack/react-query', from: '5.59.0', to: '5.62.3' },
    risk: { risk: 'low', summary: 'Adds options only; the basket and search hooks use none of what changed.' },
  },
  {
    number: 429,
    title: 'Update dependency sharp to v0.34.2',
    author: 'Renovate Bot',
    ciStatus: 'failing',
    ageMins: 60 * 14,
    update: { kind: 'minor', packageName: 'sharp', from: '0.33.5', to: '0.34.2' },
    risk: {
      risk: 'medium',
      summary: 'The cover resizer goes through sharp on every book page; 0.34 changes the default WebP effort.',
    },
    outcome: {
      outcome: 'upstream-bug',
      summary:
        'Resizing a CMYK JPEG cover throws `Input buffer has corrupt header` on 0.34.2 only. Reported upstream; ' +
        'fixed on their main branch and not yet released.',
      upstreamUrl: 'https://github.com/lovell/sharp/issues/4398',
      fixedIn: '0.34.3',
      mins: 60 * 6,
    },
  },
  {
    number: 430,
    title: 'Update dependency zod to v3.24.2',
    author: 'Renovate Bot',
    ciStatus: 'passing',
    ageMins: 60 * 3,
    update: { kind: 'patch', packageName: 'zod', from: '3.24.1', to: '3.24.2' },
    risk: { risk: 'low', summary: 'One fix to error-map ordering; the checkout forms read no ordering.' },
  },
  {
    number: 432,
    title: 'Update dependency pg to v8.13.3',
    author: 'Renovate Bot',
    ciStatus: 'pending',
    ageMins: 25,
    update: { kind: 'patch', packageName: 'pg', from: '8.13.1', to: '8.13.3' },
    risk: 'stale',
  },
  {
    number: 433,
    title: 'Bump the github-actions group with 2 updates',
    author: 'dependabot[bot]',
    ciStatus: 'passing',
    ageMins: 60 * 74,
    update: { kind: 'unknown', packageName: null, from: null, to: null },
    risk: { risk: 'low', summary: 'actions/checkout and actions/setup-node; the workflow pins neither input.' },
  },
  {
    number: 434,
    title: 'Update dependency eslint-plugin-react-hooks to v5.2.0',
    author: 'Renovate Bot',
    ciStatus: 'passing',
    ageMins: 60 * 2,
    update: { kind: 'minor', packageName: 'eslint-plugin-react-hooks', from: '5.1.0', to: '5.2.0' },
    outcome: {
      outcome: 'adapted',
      summary:
        'The new rule flagged a stale closure in the wishlist hook; the dependency array is fixed on the branch.',
      upstreamUrl: null,
      fixedIn: null,
      mins: 50,
    },
  },
];

function botPr(seed: BotSeed, now: number): AssessedBotPr {
  const headSha = `${seed.number.toString(16)}c0ffee${seed.ageMins.toString(16)}`.padEnd(40, '0').slice(0, 40);
  const assessedAt = at(now, Math.min(seed.ageMins, 60 * 4) - 5);
  const risk: BotPrRisk | null =
    seed.risk === undefined || seed.risk === 'stale'
      ? null
      : { prNumber: seed.number, headSha, runId: RISK_RUN, assessedAt, ...seed.risk };
  const outcome: BotPrOutcome | null =
    seed.outcome === undefined
      ? null
      : {
          prNumber: seed.number,
          headSha,
          outcome: seed.outcome.outcome,
          summary: seed.outcome.summary,
          upstreamUrl: seed.outcome.upstreamUrl,
          fixedIn: seed.outcome.fixedIn,
          recordedAt: at(now, seed.outcome.mins),
        };
  return {
    number: seed.number,
    title: seed.title,
    author: seed.author,
    ciStatus: seed.ciStatus,
    reviewers: seed.reviewing === true ? [{ id: 'u-you', name: 'You' }] : [],
    viewerReviewing: seed.reviewing === true,
    url: `${REPO}/pull/${seed.number}`,
    createdAt: at(now, seed.ageMins),
    headSha,
    update: seed.update,
    risk,
    outcome,
  };
}

function botPrs(_url: URL, now: number): BotPrsPayload {
  return {
    configured: true,
    readAt: at(now, 2),
    error: null,
    pullRequests: BOT_SEEDS.map((seed) => botPr(seed, now)),
    risk: {
      schedule: '0 7 * * 1-5',
      nextRunAt: new Date(Math.ceil(now / DAY_MS) * DAY_MS + 7 * 3_600_000).toISOString(),
      run: {
        id: RISK_RUN,
        status: 'done',
        trigger: 'schedule',
        createdAt: at(now, 60 * 4 + 10),
        settledAt: at(now, 60 * 4 - 5),
        prs: 6,
      },
    },
  };
}

function guidance(url: URL, now: number): GuidancePayload {
  const goal = url.searchParams.get('goal');
  const by = { by: 300, byName: 'the supervisor of feature #300', correction: null, correctedAt: null };
  const all: GuidancePayload['guidance'] = [
    {
      ...by,
      id: 3,
      goal: 333,
      kind: 'answer',
      asked: 'The basket already has a “not buying yet” row. Use that, or make a new list?',
      said: 'Make a new list. Do not add to the basket row.',
      basis: [
        {
          from: 'feature',
          where: '#300',
          quote: 'keep a book somewhere that isn’t the basket',
          checked: true,
        },
        { from: 'docs', where: 'docs/basket.md', quote: 'Everything in the basket expires overnight.', checked: true },
      ],
      agentId: null,
      at: at(now, 22),
    },
    {
      ...by,
      id: 2,
      goal: 333,
      kind: 'answer',
      asked: 'How many books can somebody save?',
      said: 'Do not limit it for now.',
      basis: [
        {
          from: 'judgement',
          where: null,
          quote: 'Neither ticket gives a number, and a limit is easy to add later.',
          checked: false,
        },
      ],
      agentId: null,
      at: at(now, 64),
    },
  ];
  return { guidance: goal === null ? all : all.filter((g) => String(g.goal) === goal) };
}

function handled(_url: URL, now: number): HandledPayload {
  const actions: HandledAction[] = [
    {
      id: 41,
      kind: 'placement',
      issueNumber: 392,
      before: 'Inkwell',
      after: 'Inkwell\\Checkout and payments',
      reason: 'The appraisal proposed this board',
      state: 'open',
      createdAt: at(now, 18),
    },
    {
      id: 42,
      kind: 'profile',
      issueNumber: 392,
      before: null,
      after: 'deep',
      reason: 'The appraisal proposed “deep”',
      state: 'open',
      createdAt: at(now, 18),
    },
    {
      id: 39,
      kind: 'placement',
      issueNumber: 382,
      before: 'Inkwell',
      after: 'Inkwell\\After the order',
      reason: 'The appraisal proposed this board',
      state: 'checked',
      createdAt: at(now, 60 * 3),
    },
    {
      id: 40,
      kind: 'profile',
      issueNumber: 382,
      before: 'standard',
      after: 'fast',
      reason: 'The appraisal proposed “fast”',
      state: 'open',
      createdAt: at(now, 60 * 3),
    },
    {
      id: 37,
      kind: 'profile',
      issueNumber: 371,
      before: null,
      after: 'fast',
      reason: 'The appraisal proposed “fast”',
      state: 'checked',
      createdAt: at(now, 60 * 7),
    },
    {
      id: 35,
      kind: 'placement',
      issueNumber: 359,
      before: 'Inkwell',
      after: 'Inkwell\\Running the shop',
      reason: 'The appraisal proposed this board',
      state: 'undone',
      createdAt: at(now, 60 * 11),
    },
    {
      id: 36,
      kind: 'profile',
      issueNumber: 359,
      before: 'fast',
      after: 'standard',
      reason: 'The appraisal proposed “standard”',
      state: 'open',
      createdAt: at(now, 60 * 11),
    },
  ];
  return { actions };
}

interface ErrorSeed {
  environment: string;
  fingerprint: string;
  title: string;
  operation: string | null;
  frames: string[];
  firstMins: number;
  lastMins: number;
  returnedMins?: number;
  counts: number[];
  state: AppErrorState;
  ignored?: boolean;
  spike?: { perDay: number; baselinePerDay: number };
  link?: AppErrorLink;
  tracker?: AppErrorTracker;
  triage?: Omit<AppErrorTriage, 'at' | 'detailReadAt' | 'detailQuery'> & { mins: number | null };
  dismissed?: string[];
  onGoal?: AppErrorOnGoal;
  detail?: AppErrorDetail;
}

const FP = {
  refund: 'TypeError|ledger/refundEntry.ts:writeRefundEntry|POST /api/orders/{id}/refunds',
  covers: 'CoverResizeError|covers/resize.ts:resizeCover|GET /covers/{isbn}',
  timeout: 'PaymentProviderTimeout|payments/client.ts:createIntent|POST /api/checkout/pay',
  wishlist: 'UniqueViolation|wishlist/store.ts:addItem|POST /api/wishlist',
  shelves: 'EmptyRollupError|shelves/rank.ts:rankShelf|GET /',
  dispatch: 'RangeError|orders/dispatch.ts:formatDispatchDate|GET /account/orders',
  abort: 'AbortError|search/suggest.ts:fetchSuggestions|GET /api/search/suggest',
} as const;

const DETAIL: Record<string, AppErrorDetail> = {
  [FP.refund]: {
    message: "TypeError: Cannot read properties of undefined (reading 'amountMinor')",
    stack: [
      "TypeError: Cannot read properties of undefined (reading 'amountMinor')",
      '    at writeRefundEntry (src/ledger/refundEntry.ts:38:31)',
      '    at RefundService.issue (src/refunds/service.ts:92:11)',
      '    at async POST /api/orders/:id/refunds (src/routes/refunds.ts:24:5)',
    ].join('\n'),
  },
  [FP.covers]: {
    message: 'CoverResizeError: width 0 is not a supported cover width (isbn 9780747532699)',
    stack: [
      'CoverResizeError: width 0 is not a supported cover width',
      '    at resizeCover (src/covers/resize.ts:57:13)',
      '    at coverHandler (src/routes/covers.ts:19:22)',
    ].join('\n'),
  },
  [FP.timeout]: {
    message: 'PaymentProviderTimeout: POST /v1/payment_intents did not answer within 10000ms',
    stack: null,
  },
  [FP.shelves]: {
    message: 'EmptyRollupError: the weekly sales rollup for 2026-W48 returned no rows',
    stack: [
      'EmptyRollupError: the weekly sales rollup for 2026-W48 returned no rows',
      '    at rankShelf (src/shelves/rank.ts:44:11)',
      '    at buildHomepage (src/pages/home.ts:31:20)',
    ].join('\n'),
  },
};

function errorSeeds(): ErrorSeed[] {
  const refundLink: AppErrorLink = {
    goalRef: 'issue:395',
    how: ['frame-match'],
    why: 'src/ledger/refundEntry.ts:writeRefundEntry is in the diff #395 landed (PR #420).',
    candidates: 2,
    tied: [],
  };
  const coversLink: AppErrorLink = {
    goalRef: 'issue:398',
    how: ['test-arrival', 'frame-match'],
    why: 'First seen on staging 6 minutes after #398 arrived there, and src/covers/resize.ts is in its diff (PR #424).',
    candidates: 2,
    tied: [],
  };
  const shelvesLink: AppErrorLink = {
    goalRef: null,
    how: ['route-hint'],
    why: 'GET / is touched by both goals that arrived on staging in the window; no frame singles one out.',
    candidates: 3,
    tied: ['issue:364', 'issue:398'],
  };
  return [
    {
      environment: 'prod',
      fingerprint: FP.refund,
      title: "TypeError: Cannot read properties of undefined (reading 'amountMinor')",
      operation: 'POST /api/orders/{id}/refunds',
      frames: ['src/ledger/refundEntry.ts:38 writeRefundEntry', 'src/refunds/service.ts:92 RefundService.issue'],
      firstMins: 1,
      lastMins: 0,
      counts: [...Array<number>(13).fill(0), 4],
      state: 'new',
      link: refundLink,
      tracker: { status: 'none', ticketRef: null, note: null },
      triage: {
        verdict: 'caused-by',
        goalRef: 'issue:395',
        confidence: 'high',
        reason:
          'Partial refunds pass no line items, and the new ledger writer reads `lines[0].amountMinor` unguarded. ' +
          'Every occurrence is a partial refund.',
        note:
          'Fails in writeRefundEntry (src/ledger/refundEntry.ts:38), called from RefundService.issue.\n' +
          'The new ledger writer from #395 reads lines[0].amountMinor without checking lines is non-empty.\n' +
          'Partial refunds send no line items, so every partial refund since the deploy fails; full refunds work.\n' +
          'Check first: whether any partial refund has succeeded since the deploy.',
        queued: false,
        mins: 0,
      },
      onGoal: { goalRef: 'issue:395', basis: 'linked' },
    },
    {
      environment: 'prod',
      fingerprint: FP.covers,
      title: 'CoverResizeError: width 0 is not a supported cover width',
      operation: 'GET /covers/{isbn}',
      frames: ['src/covers/resize.ts:57 resizeCover', 'src/routes/covers.ts:19 coverHandler'],
      firstMins: 14,
      lastMins: 3,
      counts: [...Array<number>(13).fill(0), 37],
      state: 'new',
      link: coversLink,
      tracker: { status: 'open', ticketRef: '#437', note: null },
      triage: {
        verdict: null,
        goalRef: null,
        confidence: null,
        reason: null,
        note: null,
        queued: true,
        mins: null,
      },
      onGoal: { goalRef: 'issue:398', basis: 'linked' },
    },
    {
      environment: 'prod',
      fingerprint: FP.timeout,
      title: 'PaymentProviderTimeout: POST /v1/payment_intents did not answer within 10000ms',
      operation: 'POST /api/checkout/pay',
      frames: ['src/payments/client.ts:118 createIntent'],
      firstMins: 60 * 24 * 12,
      lastMins: 1,
      counts: [2, 1, 0, 3, 1, 2, 0, 1, 2, 1, 3, 1, 2, 41],
      state: 'spiking',
      spike: { perDay: 41, baselinePerDay: 1.5 },
      tracker: { status: 'none', ticketRef: null, note: null },
      triage: {
        verdict: 'pre-existing',
        goalRef: null,
        confidence: 'medium',
        reason:
          'The timeout predates both deploys in the window and neither touched the payment client; the provider’s ' +
          'status page reports degraded latency in eu-west since 09:40.',
        note: null,
        queued: false,
        mins: 9,
      },
    },
    {
      environment: 'prod',
      fingerprint: FP.wishlist,
      title: 'UniqueViolation: duplicate key value violates unique constraint "wishlist_items_pkey"',
      operation: 'POST /api/wishlist',
      frames: ['src/wishlist/store.ts:66 addItem'],
      firstMins: 60 * 24 * 28,
      lastMins: 40,
      returnedMins: 60 * 5,
      counts: [...Array<number>(13).fill(0), 6],
      state: 'returned',
      tracker: { status: 'closed', ticketRef: '#351', note: 'Closed 9 days ago as fixed; it has come back since.' },
    },
    {
      environment: 'prod',
      fingerprint: FP.dispatch,
      title: 'RangeError: Invalid time value',
      operation: 'GET /account/orders',
      frames: ['src/orders/dispatch.ts:22 formatDispatchDate'],
      firstMins: 60 * 24 * 11,
      lastMins: 60 * 24 * 6,
      counts: [0, 0, 0, 5, 12, 9, 3, 2, 0, 0, 0, 0, 0, 0],
      state: 'gone',
      tracker: { status: 'closed', ticketRef: '#386', note: null },
    },
    {
      environment: 'prod',
      fingerprint: FP.abort,
      title: 'AbortError: The user aborted a request.',
      operation: 'GET /api/search/suggest',
      frames: ['src/search/suggest.ts:14 fetchSuggestions'],
      firstMins: 60 * 24 * 13,
      lastMins: 2,
      counts: [88, 91, 77, 102, 95, 84, 110, 97, 89, 93, 101, 86, 90, 44],
      state: 'steady',
      ignored: true,
    },
    {
      environment: 'staging',
      fingerprint: FP.covers,
      title: 'CoverResizeError: width 0 is not a supported cover width',
      operation: 'GET /covers/{isbn}',
      frames: ['src/covers/resize.ts:57 resizeCover', 'src/routes/covers.ts:19 coverHandler'],
      firstMins: 60,
      lastMins: 8,
      counts: [...Array<number>(13).fill(0), 12],
      state: 'new',
      link: coversLink,
      tracker: { status: 'open', ticketRef: '#437', note: null },
      triage: {
        verdict: 'caused-by',
        goalRef: 'issue:398',
        confidence: 'high',
        reason:
          'The viewport-width cover route forwards `w=0` when the image has not laid out yet; the old route clamped it.',
        note: null,
        queued: false,
        mins: 30,
      },
      onGoal: { goalRef: 'issue:398', basis: 'linked' },
    },
    {
      environment: 'staging',
      fingerprint: FP.shelves,
      title: 'EmptyRollupError: the weekly sales rollup returned no rows',
      operation: 'GET /',
      frames: ['src/shelves/rank.ts:44 rankShelf', 'src/pages/home.ts:31 buildHomepage'],
      firstMins: 48,
      lastMins: 12,
      counts: [...Array<number>(13).fill(0), 9],
      state: 'new',
      link: shelvesLink,
      tracker: { status: 'none', ticketRef: null, note: null },
      triage: {
        verdict: 'unclear',
        goalRef: 'issue:364',
        confidence: 'low',
        reason:
          'The shelf ranking now reads the weekly rollup, which staging only builds on Mondays; it may be data, ' +
          'not code. The cover change does not reach this path.',
        note: null,
        queued: false,
        mins: 20,
      },
      dismissed: ['issue:398'],
      onGoal: { goalRef: 'issue:364', basis: 'guess' },
    },
    {
      environment: 'staging',
      fingerprint: FP.refund,
      title: "TypeError: Cannot read properties of undefined (reading 'amountMinor')",
      operation: 'POST /api/orders/{id}/refunds',
      frames: ['src/ledger/refundEntry.ts:38 writeRefundEntry', 'src/refunds/service.ts:92 RefundService.issue'],
      firstMins: 60 * 24 * 2,
      lastMins: 60 * 3,
      counts: [...Array<number>(12).fill(0), 3, 2],
      state: 'steady',
      link: refundLink,
      tracker: { status: 'none', ticketRef: null, note: null },
    },
  ];
}

function retainedDays(now: number): string[] {
  return Array.from({ length: 14 }, (_, i) => new Date(now - (13 - i) * DAY_MS).toISOString().slice(0, 10));
}

function groupView(seed: ErrorSeed, now: number): AppErrorGroupView {
  const days = retainedDays(now);
  const daily = days.map((day, i) => ({ day, count: seed.counts[i] ?? 0 }));
  const group: AppErrorGroup = {
    environment: seed.environment,
    fingerprint: seed.fingerprint,
    title: seed.title,
    operation: seed.operation,
    version: seed.environment === 'prod' ? '2026.12.3-1' : '2026.12.3-4',
    frames: seed.frames,
    hasDetail: DETAIL[seed.fingerprint] !== undefined,
    url: `https://portal.azure.com/#blade/AppInsightsExtension/DetailsV2Blade/fingerprint/${encodeURIComponent(seed.fingerprint)}`,
    firstSeen: at(now, seed.firstMins),
    lastSeen: at(now, seed.lastMins),
    returnedAt: seed.returnedMins === undefined ? null : at(now, seed.returnedMins),
    daily,
  };
  const triage: AppErrorTriage | null =
    seed.triage === undefined
      ? null
      : {
          verdict: seed.triage.verdict,
          goalRef: seed.triage.goalRef,
          confidence: seed.triage.confidence,
          reason: seed.triage.reason,
          note: seed.triage.note,
          queued: seed.triage.queued,
          at: seed.triage.mins === null ? null : at(now, seed.triage.mins),
          detailReadAt: seed.triage.mins === null ? null : at(now, seed.triage.mins + 1),
          detailQuery: seed.triage.mins === null ? null : { at: at(now, seed.triage.mins + 1), ok: true },
        };
  return {
    ...group,
    key: appErrorKey(PROJECT, seed.fingerprint),
    state: seed.state,
    count: seed.counts.reduce((sum, n) => sum + n, 0),
    ignored: seed.ignored ?? false,
    snooze: null,
    spike: seed.spike ?? null,
    link: seed.link ?? null,
    tracker: seed.tracker ?? null,
    triage,
    dismissed: seed.dismissed ?? [],
    onGoal: seed.onGoal ?? null,
  };
}

const STATE_RANK: Record<AppErrorState, number> = { new: 0, returned: 1, spiking: 2, steady: 3, gone: 4 };

function band(view: AppErrorEnvironmentView): AppErrorBandView {
  return {
    band: view.band,
    declared: false,
    environments: [view.environment],
    status: view.reading?.status ?? null,
    groups: view.groups.map((g) => ({
      key: g.key,
      fingerprint: g.fingerprint,
      title: g.title,
      state: g.state,
      environments: [view.environment],
      count: g.count,
      lastSeen: g.lastSeen,
    })),
  };
}

function appErrors(_url: URL, now: number): AppErrorsPayload {
  const seeds = errorSeeds();
  const reads: Record<string, AppErrorRead> = {
    prod: {
      environment: 'prod',
      status: 'ok',
      detail: null,
      readAt: at(now, 1),
      okAt: at(now, 1),
      query:
        'exceptions | where timestamp > ago(14d) | summarize count() by problemId, operation_Name, bin(timestamp, 1d)',
      queryLink: 'https://portal.azure.com/#blade/Microsoft_Azure_Monitoring_Logs/LogsBlade/resourceId/inkwell-prod',
    },
    staging: {
      environment: 'staging',
      status: 'unknown',
      detail: 'the errors command exited 1: az monitor app-insights query timed out after 30s',
      readAt: at(now, 2),
      okAt: at(now, 7),
      query: null,
      queryLink: null,
    },
  };
  const heads: Record<string, AppErrorEnvironmentView['head']> = {
    prod: {
      environment: 'prod',
      sha: '9c41e7d2a0b8f3c56e1d4a7b2c9f0e83d5a6b1c4',
      previousSha: '3f8b2a91c7d04e6f5a2b8c1d9e7f0a4b6c3d2e15',
      observedAt: at(now, 1),
      changedAt: at(now, 2),
    },
    staging: {
      environment: 'staging',
      sha: 'b72d4e1f9a0c8b3e6d5f2a7c1e9b4d0a8f3c6e21',
      previousSha: '9c41e7d2a0b8f3c56e1d4a7b2c9f0e83d5a6b1c4',
      observedAt: at(now, 2),
      changedAt: at(now, 6),
    },
  };
  const environments = ['prod', 'staging'].map((environment): AppErrorEnvironmentView => ({
    environment,
    band: environment,
    reading: reads[environment] ?? null,
    head: heads[environment] ?? null,
    groups: seeds
      .filter((s) => s.environment === environment)
      .map((s) => groupView(s, now))
      .sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state] || b.lastSeen.localeCompare(a.lastSeen)),
  }));
  return { project: PROJECT, environments, bands: environments.map(band) };
}

function appErrorDetail(url: URL): AppErrorDetail | null {
  return DETAIL[url.searchParams.get('fingerprint') ?? ''] ?? null;
}

function stepIns(_url: URL, now: number): StepInsPayload {
  const at = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
  const feature = { owner: 300, ownerName: 'the supervisor of feature #300', cameBackAfter: null };
  const cause = (label: string, source: string | null, line: string) => ({
    label,
    source,
    line,
    by: feature.ownerName,
  });
  return {
    days: 28,
    stepIns: [
      {
        ...feature,
        key: 'guidance:4',
        goal: 333,
        kind: 'corrected',
        subject: 'guidance:4',
        asked: 'Keep saved items for thirty days, then clear them.',
        said: 'Never clear them. Customers use the list as a wish list.',
        at: at(1),
        fix: null,
        cause: null,
      },
      {
        ...feature,
        key: 'escalation:a',
        goal: 333,
        kind: 'answered',
        subject: 'escalation:a',
        asked: 'Can a guest save items, or only someone signed in?',
        said: 'Signed in only.',
        at: at(20),
        cause: cause('requirement', 'ticket', 'The story never says who can save an item.'),
        fix: {
          how: 'suggested',
          line: 'Suggested an acceptance criterion on #333: signed-in customers only.',
          at: at(19),
        },
        cameBackAfter: at(70),
      },
      {
        ...feature,
        key: 'typed:b',
        owner: 364,
        ownerName: 'the supervisor of #364',
        goal: 364,
        kind: 'typed',
        subject: 'typed:b',
        asked: null,
        said: 'Use the sandbox account, not the live one.',
        at: at(44),
        cause: cause('access', 'project-skill', 'Nothing says which payment account tests may use.'),
        fix: { how: 'operator', line: 'The test-local skill needs the sandbox account named in it.', at: at(43) },
      },
      {
        ...feature,
        key: 'instruct:c',
        goal: 333,
        kind: 'note',
        subject: 'instruct:c',
        asked: null,
        said: 'Add a count beside the saved list too.',
        at: at(71),
        cause: cause('nothing-missing', null, 'A new wish, not something anyone could have known.'),
        fix: null,
      },
    ],
  };
}

export const demoDesksRoutes: DemoRoutes = {
  '/api/bot-prs': botPrs,
  '/api/guidance': guidance,
  '/api/step-ins': stepIns,
  '/api/handled': handled,
  '/api/app-errors': appErrors,
  '/api/app-errors/detail': appErrorDetail,
};
