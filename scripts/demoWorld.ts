import type { AppState, SupervisorFeedPage, SupervisorGoalPayload } from '../web/src/types.js';

// → docs/spec/19-development.md#the-demo-cockpit

export type DemoFixtures = {
  buildFixtureState: () => AppState;
  fixtureSupervisorGoal: (now: number, goal: number) => SupervisorGoalPayload;
};

const EMPTY_FEED: SupervisorFeedPage = { rows: [], more: false };

type DemoAnswer = { status: number; body: unknown };

const SHOWCASE_ASKS = ['esc-7', 'esc-3', 'esc-6', 'esc-9', 'esc-1', 'esc-8', 'esc-2', 'upgrade', 'assigned:pr:415'];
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

/** The fixture world cut down to a queue an operator would really face, with the merge ask on its part. */
function showcase(state: AppState): AppState {
  const asks = state.asks
    .filter((ask) => SHOWCASE_ASKS.includes(ask.id))
    .map((ask) => (ask.id === MERGE_ASK.id ? { ...ask, prNumber: MERGE_ASK.prNumber } : ask));
  return { ...state, asks, ...partAgent(state), ...watchedPr(state) };
}

/** What the demo answers a cockpit request with — the dev server and the static build share it. */
export function demoAnswer(fixtures: DemoFixtures, method: string, url: URL): DemoAnswer {
  if (method !== 'GET') {
    return {
      status: 409,
      body: { error: 'Demo cockpit — nothing is saved. Edit test/support/cockpitFixtures.ts instead.' },
    };
  }
  if (url.pathname === '/api/state') return { status: 200, body: showcase(fixtures.buildFixtureState()) };
  const goal = /^\/api\/supervisor\/goal\/(\d+)$/.exec(url.pathname)?.[1];
  if (goal !== undefined) return { status: 200, body: fixtures.fixtureSupervisorGoal(Date.now(), Number(goal)) };
  if (url.pathname.startsWith('/api/supervisor/')) return { status: 200, body: EMPTY_FEED };
  return { status: 404, body: { error: `The demo world has no data for ${url.pathname}` } };
}
