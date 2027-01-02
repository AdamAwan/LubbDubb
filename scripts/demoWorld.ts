import type {
  AppState,
  CockpitDecision,
  OfferedMove,
  SupervisorGoalPayload,
  SupervisorTranscriptPayload,
  TracePayload,
} from '../web/src/types.js';
import type { SupervisorFeedPage } from '../src/wire.js';
import { demoPlans } from '../test/support/demoPlans.js';
import { demoGlance, demoTown } from '../test/support/demoTown.js';
import type { DemoRoutes } from '../test/support/demoRoutes.js';

// → docs/spec/development.md#the-demo-cockpit

export type DemoFixtures = {
  buildFixtureState: () => AppState;
  fixtureSupervisorGoal: (now: number, goal: number) => SupervisorGoalPayload;
  fixtureSupervisorTranscript: (now: number, goal: number, session: string | null) => SupervisorTranscriptPayload;
  fixtureOrchestration: (now: number) => { decisions: CockpitDecision[]; offered: OfferedMove[] };
  fixtureTrace: (now: number, of: string, decisions: readonly CockpitDecision[]) => TracePayload | null;
  routes: DemoRoutes;
  reading: (url: URL, now: number) => unknown;
  story: (step: number, url: URL, body: unknown, now: number) => unknown;
  town: boolean;
};

const EMPTY_FEED: SupervisorFeedPage = { rows: [], more: false };

type DemoAnswer = { status: number; body: unknown };

const SHOWCASE_ASKS = [
  'esc-7',
  'esc-3',
  'esc-6',
  'esc-10',
  'esc-11',
  'esc-9',
  'esc-1',
  'esc-12',
  'esc-8',
  'esc-2',
  'esc-13',
  'upgrade',
  'assigned:pr:415',
];
const MERGE_ASK = { id: 'esc-7', prNumber: 413 };

const HOUR = 3_600_000;

/** What the fixture's own agents are out for, as the origins the dispatcher gives that work. */
const JOBS: Readonly<Record<string, string>> = {
  'agent-a1': 'pr:412:ci',
  'agent-a2': 'pr:409:mergeable',
  'agent-a5': 'issue:399:investigate',
};

/** More agents, so the line draws a worker on a branch, a reviewer and a tester. */
const EXTRA_AGENTS = [
  {
    from: 'agent-a4',
    id: 'agent-a6',
    origin: 'issue:390:part:refunds',
    branch: 'issue/390/refunds',
    title: 'Move refunds onto the new provider (#390 · refunds)',
    note: 'moving refunds onto the new provider',
  },
  {
    from: 'agent-a1',
    id: 'agent-a7',
    origin: 'pr:431:review',
    branch: 'review/pr-431',
    title: 'Review PR #431',
    note: 'Reading how a receipt is built when a refund is partial',
  },
  {
    from: 'agent-a1',
    id: 'agent-a8',
    origin: 'issue:395:validate-local:demo',
    branch: 'validate-local/issue/395',
    title: 'Run #395’s checks locally',
    note: 'Refunding a test order, then reading the ledger for the day',
  },
  {
    from: 'agent-a1',
    id: 'agent-a9',
    origin: 'issue:384:plan',
    branch: 'plan/issue/384',
    title: 'Plan #384',
    note: 'Reading how a delivery date is worked out today',
  },
];

/** A builder that died twenty minutes ago with nobody on its goal since, so the line draws a ghost. */
const DEAD = { from: 'agent-a4', id: 'agent-d1', origin: 'issue:345', title: 'Fix the stock sync’s lost claim (#345)' };

/** A goal being planned, which the fixture world has none of. */
const PLANNED = { like: 382, number: 384 };
const PLANNED_AS = {
  number: PLANNED.number,
  title: 'Say when a book will arrive',
  linkedPrNumber: null,
  shortfall: null,
  spend: null,
};

/** Goals closed lately and how many parts each had, so the trophy shelf has trophies of every size. */
const CLOSED: readonly { number: number; title: string; days: number; parts: number }[] = [
  { number: 318, title: 'Remember the last shelf a customer browsed', days: 26, parts: 0 },
  { number: 321, title: 'Let customers follow an author', days: 21, parts: 5 },
  { number: 324, title: 'Show the series a book belongs to', days: 17, parts: 2 },
  { number: 329, title: 'The search box loses its text on back', days: 12, parts: 0 },
  { number: 335, title: 'Print a packing slip with every order', days: 8, parts: 3 },
  { number: 348, title: 'Say which edition is in stock', days: 4, parts: 0 },
];

/** The fixture world's own closed goal, which the town paid for like the rest. */
const CLOSED_BY_FIXTURE = { number: 357, parts: 0 };

/** How long the operator has left an agent's question, so its robot's wait shows. */
const OLD_ASKS: Readonly<Record<string, { hours: number; agent: string }>> = {
  'esc-9': { hours: 1.5, agent: 'agent-a5' },
  'esc-6': { hours: 5.1, agent: 'agent-a4' },
};

const hoursAgo = (hours: number): string => new Date(Date.now() - hours * HOUR).toISOString();

function fleet(state: AppState): Pick<AppState, 'agents' | 'tasks'> {
  const asked = new Map(Object.values(OLD_ASKS).map(({ agent, hours }) => [agent, hours]));
  const agents = state.agents.map((a) => {
    const hours = asked.get(a.id);
    return hours === undefined ? a : { ...a, startedAt: hoursAgo(hours + 0.5) };
  });
  const tasks = state.tasks.map((t) => ({ ...t, originRef: JOBS[t.agentId ?? ''] ?? t.originRef }));
  for (const { from, id, origin, branch, title, note } of EXTRA_AGENTS) {
    const agent = state.agents.find((a) => a.id === from);
    const task = state.tasks.find((t) => t.agentId === from);
    if (agent === undefined || task === undefined) continue;
    const taskId = `task-${id}`;
    agents.push({ ...agent, id, taskId, note });
    tasks.push({ ...task, id: taskId, agentId: id, title, originRef: origin, branch });
  }
  const builder = state.agents.find((a) => a.id === DEAD.from);
  const built = state.tasks.find((t) => t.agentId === DEAD.from);
  if (builder !== undefined && built !== undefined) {
    const taskId = `task-${DEAD.id}`;
    const ended = { status: 'failed' as const, pid: null, startedAt: hoursAgo(1), endedAt: hoursAgo(1 / 3) };
    agents.push({ ...builder, ...ended, id: DEAD.id, taskId });
    tasks.push({ ...built, id: taskId, agentId: DEAD.id, title: DEAD.title, originRef: DEAD.origin, status: 'failed' });
  }
  return { agents, tasks };
}

/** Room for more agents than are out, so the bench has somebody on it. */
const DEMO_CAP = 12;

const SNOOZED = 359;

/** One goal set aside for three days, so the line draws a sleeping robot. */
function snoozed(world: AppState['world']): AppState['world'] {
  const pause = { originRef: `issue:${SNOOZED}`, since: hoursAgo(2), until: hoursAgo(-72) };
  return { ...world, issues: world.issues.map((i) => (i.number === SNOOZED ? { ...i, snoozed: pause } : i)) };
}

/** The goal being planned, and #345 put under a feature so the ghost's goal is on the line. */
function troubled(issues: AppState['world']['issues']): AppState['world']['issues'] {
  const like = issues.find((i) => i.number === PLANNED.like);
  const parent = issues.find((i) => i.number === 368)?.parent ?? null;
  const placed = issues.map((i) => (i.number === 345 ? { ...i, parent } : i));
  if (like === undefined) return placed;
  const pickup = { eligible: false, status: 'planning' as const, reasons: ['being planned'] };
  const planned = { ...like, ...PLANNED_AS, id: 'iss-384', pickup };
  return [...placed, planned];
}

/** The closed goals on the trophy shelf, each with as many merged parts as `CLOSED` gives it. */
function closed(state: AppState): Pick<AppState, 'retainedRuns' | 'plans' | 'planParts'> {
  const [run] = state.retainedRuns;
  const [plan] = state.plans;
  const [part] = state.planParts;
  if (run === undefined || plan === undefined || part === undefined) return state;
  const runs = CLOSED.map(({ number, title, days }) => ({
    ...run,
    id: `iss-${number}`,
    number,
    title,
    stale: {
      lastSeenAt: hoursAgo(days * 24),
      tracker: { state: 'closed' as const, workItemState: 'Resolved', changedAt: hoursAgo(days * 24) },
    },
  }));
  const big = CLOSED.filter((g) => g.parts > 0);
  const plans = big.map(({ number }) => ({
    ...plan,
    id: `plan-${number}`,
    originRef: `issue:${number}`,
    status: 'active' as const,
  }));
  const parts = big.flatMap(({ number, parts: count }) =>
    Array.from({ length: count }, (_, i) => ({
      ...part,
      id: `part-${number}-${i}`,
      planId: `plan-${number}`,
      slug: `step-${i + 1}`,
      seq: i,
      prNumber: null,
      status: 'merged' as const,
    })),
  );
  return {
    retainedRuns: [...state.retainedRuns, ...runs],
    plans: [...state.plans, ...plans],
    planParts: [...state.planParts, ...parts],
  };
}

const WATCHED_PR = { number: 426, branch: 'feature/admin-header-bar' };

/** #396's pull request moved onto a person's branch, so the line draws a goal the harness only watches. */
function watchedPr(state: AppState): Pick<AppState, 'world'> {
  const pullRequests = state.world.pullRequests.map((pr) =>
    pr.number === WATCHED_PR.number ? { ...pr, branch: WATCHED_PR.branch } : pr,
  );
  return { world: snoozed({ ...state.world, pullRequests, issues: troubled(state.world.issues) }) };
}

const RELEASE_WATCH = {
  from: 'issue:398',
  goal: 'issue:364',
  check: 'No shelf is ordered by a week with no sales',
  unread: 'The shelf loads as fast as it did',
};

/** #364's release watched on staging with one check still unread, beside #398's clean watch, so the line draws two lighthouses. */
function releaseWatch(state: AppState): Pick<AppState, 'goalWatchWindows'> {
  const window = state.goalWatchWindows.find((w) => w.goalRef === RELEASE_WATCH.from);
  const check = window?.checks.find((c) => c.kind === 'signal');
  if (window === undefined || check === undefined) return state;
  const goalRef = RELEASE_WATCH.goal;
  const reading = check.reading === null ? null : { ...check.reading, goalRef };
  const unread = { ...check, checkId: 'slow-weeks', title: RELEASE_WATCH.unread, reading: null };
  const watched = { ...window, goalRef, checks: [{ ...check, title: RELEASE_WATCH.check, reading }, unread] };

  const begun = { ...window, openedAt: new Date(Date.parse(window.settlesAt) - 48 * HOUR).toISOString() };
  return { goalWatchWindows: [...state.goalWatchWindows.map((w) => (w === window ? begun : w)), watched] };
}

/** A few more cycles' decisions and each goal's unpicked menu, so the Orchestrator tab has something to show. */
function orchestration(state: AppState, fixtures: DemoFixtures): Pick<AppState, 'decisions' | 'upcoming'> {
  const extra = fixtures.fixtureOrchestration(Date.now());
  const upcoming = state.upcoming === null ? null : { ...state.upcoming, offered: extra.offered };
  return { decisions: [...extra.decisions, ...state.decisions], upcoming };
}

const REVIEWER_ASK = {
  prNumber: 411,
  people: [
    { id: 'u-maya', name: 'Maya Chen' },
    { id: 'u-tom', name: 'Tom Okafor' },
  ],
};

/** #411 ready for a person with nobody on it, so the Reviewers page has an ask to answer. */
function reviewerAsk(state: AppState, asks: AppState['asks']): Pick<AppState, 'world' | 'asks'> {
  const template = asks.find((ask) => ask.kind === 'assigned');
  if (template === undefined) return { world: state.world, asks };
  const { prNumber, people } = REVIEWER_ASK;
  const pullRequests = state.world.pullRequests.map((pr) =>
    pr.number === prNumber ? { ...pr, assignAsk: people } : pr,
  );
  const title = `PR #${prNumber} is ready — want to assign it to someone?`;
  const ask = {
    ...template,
    id: `assign:pr:${prNumber}`,
    kind: 'assign' as const,
    subject: { type: 'pull_request' as const, prNumber },
    title,
    summary: title,
    note: 'Nobody is on it yet',
    originRef: `pr:${prNumber}`,
    prNumber,
  };
  return { world: { ...state.world, pullRequests }, asks: [...asks, ask] };
}

/** The fixture world cut down to a queue an operator would really face, with the merge ask on its part. */
function showcase(state: AppState, fixtures: DemoFixtures): AppState {
  const asks = state.asks
    .filter((ask) => SHOWCASE_ASKS.includes(ask.id))
    .map((ask) => (ask.id === MERGE_ASK.id ? { ...ask, prNumber: MERGE_ASK.prNumber } : ask))
    .map((ask) => {
      const old = OLD_ASKS[ask.id];
      return old === undefined ? ask : { ...ask, raisedAt: hoursAgo(old.hours) };
    });
  const out = fleet(state);
  const town = !fixtures.town ? null : demoGlance(demoTown(out, Date.now()), [...CLOSED, CLOSED_BY_FIXTURE]);
  return demoPlans({
    ...state,
    config: { ...state.config, discussions: true },
    pets: null,
    town,
    control: { ...state.control, cap: DEMO_CAP },
    ...out,
    ...closed(state),
    ...releaseWatch(state),
    ...orchestration(state, fixtures),
    ...reviewerAsk({ ...state, ...watchedPr(state) }, asks),
  });
}

const STORY_COOKIE = /(?:^|;\s*)lubbdubb-story=(\d+)/;

/** The story step a cookie names, or null for the plain demo world. */
export function storyStep(cookie: string | undefined): number | null {
  const step = STORY_COOKIE.exec(cookie ?? '')?.[1];
  return step === undefined ? null : Number(step);
}

/** What the demo answers a cockpit request with — the dev server and the static build share it. */
export function demoAnswer(fixtures: DemoFixtures, method: string, url: URL, step: number | null = null): DemoAnswer {
  const answer = worldAnswer(fixtures, method, url);
  if (step === null || answer.status !== 200) return answer;
  return { status: 200, body: fixtures.story(step, url, answer.body, Date.now()) };
}

function townAnswer(fixtures: DemoFixtures): DemoAnswer {
  if (!fixtures.town) return { status: 404, body: { error: 'Robot Town is switched off.' } };
  return { status: 200, body: demoTown(showcase(fixtures.buildFixtureState(), fixtures), Date.now()) };
}

function worldAnswer(fixtures: DemoFixtures, method: string, url: URL): DemoAnswer {
  if (method !== 'GET') {
    return {
      status: 409,
      body: { error: 'Demo cockpit — nothing is saved. Edit test/support/cockpitFixtures.ts instead.' },
    };
  }
  if (url.pathname === '/api/state') return { status: 200, body: showcase(fixtures.buildFixtureState(), fixtures) };
  if (url.pathname === '/api/town') return townAnswer(fixtures);
  const goal = /^\/api\/supervisor\/goal\/(\d+)$/.exec(url.pathname)?.[1];
  if (goal !== undefined) return { status: 200, body: fixtures.fixtureSupervisorGoal(Date.now(), Number(goal)) };
  const talk = /^\/api\/supervisor\/goal\/(\d+)\/transcript$/.exec(url.pathname)?.[1];
  if (talk !== undefined) {
    const session = url.searchParams.get('session');
    return { status: 200, body: fixtures.fixtureSupervisorTranscript(Date.now(), Number(talk), session) };
  }
  if (url.pathname === '/api/trace') {
    const of = url.searchParams.get('of') ?? '';
    const { decisions } = showcase(fixtures.buildFixtureState(), fixtures);
    const trace = fixtures.fixtureTrace(Date.now(), of, decisions);
    return trace === null
      ? { status: 404, body: { error: `nothing to trace for ${of}` } }
      : { status: 200, body: trace };
  }
  const reading = fixtures.reading(url, Date.now());
  if (reading !== undefined) return { status: 200, body: reading };
  if (url.pathname.startsWith('/api/supervisor/')) return { status: 200, body: EMPTY_FEED };
  const route = fixtures.routes[url.pathname] ?? fixtures.routes[url.pathname.replace(/\/\d+$/, '/:n')];
  if (route !== undefined) return { status: 200, body: route(url, Date.now()) };
  return { status: 404, body: { error: `The demo world has no data for ${url.pathname}` } };
}
