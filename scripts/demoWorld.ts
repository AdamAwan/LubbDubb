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

const PART_AGENT = { from: 'agent-a4', id: 'agent-a6', origin: 'issue:390:part:refunds', branch: 'issue/390/refunds' };

/** One more agent, out on a part of the tree's goal, so the line draws a worker on a branch. */
function partAgent(state: AppState): Pick<AppState, 'agents' | 'tasks'> {
  const agent = state.agents.find((a) => a.id === PART_AGENT.from);
  const task = state.tasks.find((t) => t.agentId === PART_AGENT.from);
  if (agent === undefined || task === undefined) return state;
  const taskId = `task-${PART_AGENT.id}`;
  return {
    agents: [...state.agents, { ...agent, id: PART_AGENT.id, taskId, note: 'moving refunds onto the new provider' }],
    tasks: [
      ...state.tasks,
      {
        ...task,
        id: taskId,
        agentId: PART_AGENT.id,
        title: 'Move refunds onto the new provider (#390 · refunds)',
        originRef: PART_AGENT.origin,
        branch: PART_AGENT.branch,
      },
    ],
  };
}

const WATCHED_PR = { number: 426, branch: 'feature/admin-header-bar' };

/** #396's pull request moved onto a person's branch, so the line draws a goal the harness only watches. */
function watchedPr(state: AppState): Pick<AppState, 'world'> {
  const pullRequests = state.world.pullRequests.map((pr) =>
    pr.number === WATCHED_PR.number ? { ...pr, branch: WATCHED_PR.branch } : pr,
  );
  return { world: { ...state.world, pullRequests } };
}

const RELEASE_WATCH = { from: 'issue:398', goal: 'issue:364', check: 'No shelf is ordered by a week with no sales' };

/** #364's release watched on staging as #398's is, so the line draws a lighthouse. */
function releaseWatch(state: AppState): Pick<AppState, 'goalWatchWindows'> {
  const window = state.goalWatchWindows.find((w) => w.goalRef === RELEASE_WATCH.from);
  const check = window?.checks.find((c) => c.kind === 'signal');
  if (window === undefined || check === undefined) return state;
  const goalRef = RELEASE_WATCH.goal;
  const reading = check.reading === null ? null : { ...check.reading, goalRef };
  const watched = { ...window, goalRef, checks: [{ ...check, title: RELEASE_WATCH.check, reading }] };
  return { goalWatchWindows: [...state.goalWatchWindows, watched] };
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
    .map((ask) => (ask.id === MERGE_ASK.id ? { ...ask, prNumber: MERGE_ASK.prNumber } : ask));
  return demoPlans({
    ...state,
    config: { ...state.config, discussions: true },
    ...partAgent(state),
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

function worldAnswer(fixtures: DemoFixtures, method: string, url: URL): DemoAnswer {
  if (method !== 'GET') {
    return {
      status: 409,
      body: { error: 'Demo cockpit — nothing is saved. Edit test/support/cockpitFixtures.ts instead.' },
    };
  }
  if (url.pathname === '/api/state') return { status: 200, body: showcase(fixtures.buildFixtureState(), fixtures) };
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
