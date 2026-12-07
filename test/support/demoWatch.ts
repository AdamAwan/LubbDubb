import type { GoalEvidence, ProofItem, ProofPlan, SupervisorTimer } from '../../src/types.js';
import type { WatchFeature, WatchFeatureReading, WatchGoal, WatchPayload } from '../../src/wire.js';
import type { DemoRoutes } from './demoRoutes.js';

// → docs/spec/10-development.md#the-hosted-demo

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LIMIT = 14 * DAY;

const iso = (ms: number): string => new Date(ms).toISOString();

type Reading = [days: number, verdict: GoalEvidence['verdict'], seen: number, summary: string];

interface Spec {
  goal: number;
  feature: number | null;
  startedDaysAgo: number | null;
  mergedDaysAgo: number;
  env: string | null;
  items: [ProofItem, Reading[]][];
  timersIn: number[];
  verdict: WatchGoal['verdict'];
}

function item(
  id: string,
  kind: ProofItem['kind'],
  looksFor: ProofItem['looksFor'],
  what: string,
  how?: string,
): ProofItem {
  return {
    id,
    kind,
    looksFor,
    what,
    how: how ?? (kind === 'watch' ? `script: scripts/read-${id}.sh` : 'skill: release-smoke'),
    passWhen: 'Within normal',
    ...(kind === 'watch' ? { seenWhen: 'The changed path shows in the log' } : {}),
  };
}

function build(now: number, spec: Spec): WatchGoal {
  const start = spec.startedDaysAgo === null ? null : now - spec.startedDaysAgo * DAY;
  let id = spec.goal * 100;
  const evidence: GoalEvidence[] = spec.items.flatMap(([it, readings]) =>
    readings.map(([days, verdict, seen, summary]) => ({
      id: ++id,
      goal: spec.goal,
      item: it.id,
      environment: spec.env,
      verdict,
      seen,
      summary,
      detail: summary,
      capture: null,
      byAgent: null,
      createdAt: iso((start ?? now) + days * DAY),
    })),
  );
  const plan: ProofPlan = {
    goal: spec.goal,
    version: 1,
    items: spec.items.map(([it]) => it),
    doneWhen: 'Every item passes and each watch has seen the change run.',
    cannotCheck: null,
    status: 'accepted',
    note: null,
    createdAt: iso(now - (spec.mergedDaysAgo + 1) * DAY),
  };
  const timers: SupervisorTimer[] = spec.timersIn.map((h, i) => ({
    id: spec.goal * 10 + i,
    goal: spec.goal,
    dueAt: iso(now + h * HOUR),
    note: 'Read the watch items again',
    createdAt: iso(now - HOUR),
    firedAt: null,
  }));
  return {
    goal: spec.goal,
    feature: spec.feature,
    status: 'idle',
    watchStartedAt: start === null ? null : iso(start),
    watchLimitAt: start === null ? null : iso(start + LIMIT),
    mergedAt: iso(now - spec.mergedDaysAgo * DAY),
    arrivals: start === null || spec.env === null ? [] : [{ environment: spec.env, arrivedAt: iso(start) }],
    proofPlan: plan,
    evidence,
    timers,
    verdict: spec.verdict,
  };
}

function watch(_url: URL, now: number): WatchPayload {
  const specs: Spec[] = [
    {
      goal: 388,
      feature: 300,
      startedDaysAgo: 6,
      mergedDaysAgo: 6.2,
      env: 'production',
      items: [
        [
          item('author-hits', 'watch', 'effect', 'Author searches return that author’s books first'),
          [
            [1, 'pass', 140, 'Author on top in 97% of searches'],
            [3, 'pass', 410, 'Author on top in 98% of searches'],
            [5.8, 'pass', 620, 'Author on top in 98% of searches'],
          ],
        ],
        [
          item('author-use', 'watch', 'usage', 'A fifth of searches name an author'),
          [
            [3, 'pass', 410, '23% of searches'],
            [5.8, 'pass', 620, '26% of searches'],
          ],
        ],
        [
          item('search-latency', 'watch', 'harm', 'Search p95 stays under 300ms'),
          [
            [1, 'pass', 140, 'p95 188ms'],
            [2, 'pass', 260, 'p95 191ms'],
            [4, 'pass', 500, 'p95 186ms'],
            [5.8, 'pass', 620, 'p95 190ms'],
          ],
        ],
      ],
      timersIn: [],
      verdict: {
        taskId: 'demo-verdict-388',
        outcome: 'proven',
        title: 'Sign off the verdict on #388: proven, usage met expectations',
        open: true,
      },
    },
    {
      goal: 376,
      feature: 350,
      startedDaysAgo: 2,
      mergedDaysAgo: 2.1,
      env: 'production',
      items: [
        [
          item('checkout-errors', 'watch', 'harm', 'Checkout errors stay under 0.5% of orders', 'read:#21'),
          [
            [0.5, 'pass', 80, '0.2% of orders'],
            [1.4, 'fail', 210, '3.1% of orders — “code already used” on valid codes'],
            [1.9, 'fail', 260, '4.0% of orders'],
          ],
        ],
        [
          item('code-applied', 'watch', 'effect', 'A valid code takes its discount off the total'),
          [
            [0.5, 'pass', 12, '12 orders discounted'],
            [1.9, 'pass', 31, '31 orders discounted'],
          ],
        ],
        [item('code-use', 'watch', 'usage', 'One order in twenty uses a code'), []],
      ],
      timersIn: [3],
      verdict: null,
    },
    {
      goal: 364,
      feature: 360,
      startedDaysAgo: 3,
      mergedDaysAgo: 3.2,
      env: 'production',
      items: [
        [
          item('shelf-order-smoke', 'test', 'effect', 'The homepage shelves render in last week’s sales order'),
          [[0.3, 'pass', 1, 'Top three shelves match the sales report']],
        ],
        [
          item('weekly-reorder', 'watch', 'usage', 'The weekly-sales job reorders the shelves'),
          [
            [0.3, 'unknown', 0, 'The job has not run since the release'],
            [2, 'unknown', 0, 'Still no run — it only reorders on Mondays'],
          ],
        ],
        [
          item('homepage-errors', 'watch', 'harm', 'Homepage render errors stay normal'),
          [
            [0.5, 'pass', 900, 'Within normal'],
            [2, 'pass', 2400, 'Within normal'],
          ],
        ],
      ],
      timersIn: [4, 30],
      verdict: null,
    },
    {
      goal: 341,
      feature: 300,
      startedDaysAgo: 1,
      mergedDaysAgo: 1.5,
      env: 'staging',
      items: [
        [
          item('reissue-cover', 'watch', 'effect', 'A reissue shows its own cover'),
          [[0.4, 'pass', 7, '7 reissue pages, all with their own cover']],
        ],
        [item('cover-404s', 'watch', 'harm', 'Cover image 404s stay normal'), [[0.4, 'pass', 7, 'Within normal']]],
      ],
      timersIn: [20],
      verdict: null,
    },
    {
      goal: 396,
      feature: null,
      startedDaysAgo: null,
      mergedDaysAgo: 0.2,
      env: null,
      items: [
        [item('header-use', 'watch', 'usage', 'Admins use the new header’s search'), []],
        [item('admin-errors', 'watch', 'harm', 'Admin console errors stay normal'), []],
      ],
      timersIn: [],
      verdict: null,
    },
  ];
  return { goals: specs.map((s) => build(now, s)), features: features(now), featureWindowMs: 14 * DAY };
}

function series(
  now: number,
  base: number,
  every: number,
  fail: (daysAgo: number) => boolean,
  say: (fail: boolean) => string,
): WatchFeatureReading[] {
  const out: WatchFeatureReading[] = [];
  for (let ago = 13.8, i = 0; ago > 0; ago -= every, i++) {
    const bad = fail(ago);
    out.push({
      id: base + i,
      at: iso(now - ago * DAY),
      verdict: bad ? 'fail' : 'pass',
      seen: 40 + i * 3,
      summary: say(bad),
    });
  }
  return out;
}

function features(now: number): WatchFeature[] {
  return [
    {
      feature: 350,
      reads: [
        {
          id: 21,
          label: 'check-checkout-errors',
          reason: 'Checkout errors are the first sign a payment change went wrong',
          everyMinutes: 60,
          handedFrom: null,
          readings: series(
            now,
            2100,
            0.5,
            (ago) => ago < 0.7,
            (bad) => (bad ? '4.0% of orders failed' : '0.2% of orders failed'),
          ),
        },
        {
          id: 17,
          label: 'check-refund-latency',
          reason: 'Refunds should stay under a minute',
          everyMinutes: 180,
          handedFrom: 390,
          readings: series(
            now,
            1700,
            1,
            () => false,
            () => 'p95 34s',
          ),
        },
      ],
    },
    {
      feature: 300,
      reads: [
        {
          id: 12,
          label: 'check-search-health',
          reason: 'Search is how most customers find a book',
          everyMinutes: 120,
          handedFrom: null,
          readings: series(
            now,
            1200,
            0.75,
            (ago) => ago > 9 && ago < 9.8,
            (bad) => (bad ? 'p95 620ms' : 'p95 190ms'),
          ),
        },
        {
          id: 15,
          label: 'check-suggest-latency',
          reason: 'Suggestions keep up with typing',
          everyMinutes: 240,
          handedFrom: 331,
          readings: series(
            now,
            1500,
            1.5,
            () => false,
            () => 'p95 80ms',
          ),
        },
      ],
    },
    { feature: 360, reads: [] },
  ];
}

export const demoWatchRoutes: DemoRoutes = {
  '/api/watch': watch,
};
