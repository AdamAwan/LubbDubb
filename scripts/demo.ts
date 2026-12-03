import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { resolve } from 'node:path';
import { createServer, type Plugin, type ViteDevServer } from 'vite';
import type { AppState } from '../web/src/types.js';

// → docs/spec/19-development.md#the-demo-cockpit

const FIXTURES = resolve(import.meta.dirname, '../test/support/cockpitFixtures.ts');
const SUPERVISOR_FIXTURES = resolve(import.meta.dirname, '../test/support/supervisorFixtures.ts');
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

type FixtureModule = { buildFixtureState: () => AppState };
type SupervisorFixtureModule = {
  fixtureSupervisorGoal: (now: number, goal: number) => unknown;
  fixtureSupervisorTranscript: (now: number, goal: number, session: string | null) => unknown;
  fixtureOrchestration: (now: number) => Pick<AppState, 'decisions'> & {
    offered: NonNullable<NonNullable<AppState['upcoming']>['offered']>;
  };
};

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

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

/** A few more cycles' decisions and each goal's unpicked menu, so the Orchestrator tab has something to show. */
function orchestration(
  state: AppState,
  extra: ReturnType<SupervisorFixtureModule['fixtureOrchestration']>,
): Pick<AppState, 'decisions' | 'upcoming'> {
  const upcoming = state.upcoming === null ? null : { ...state.upcoming, offered: extra.offered };
  return { decisions: [...extra.decisions, ...state.decisions], upcoming };
}

/** The fixture world cut down to a queue an operator would really face, with the merge ask on its part. */
function showcase(state: AppState, supervisor: SupervisorFixtureModule): AppState {
  const asks = state.asks
    .filter((ask) => SHOWCASE_ASKS.includes(ask.id))
    .map((ask) => (ask.id === MERGE_ASK.id ? { ...ask, prNumber: MERGE_ASK.prNumber } : ask));
  return {
    ...state,
    asks,
    ...partAgent(state),
    ...watchedPr(state),
    ...orchestration(state, supervisor.fixtureOrchestration(Date.now())),
  };
}

async function demoState(vite: ViteDevServer): Promise<AppState> {
  const { buildFixtureState } = (await vite.ssrLoadModule(FIXTURES)) as FixtureModule;
  const supervisor = (await vite.ssrLoadModule(SUPERVISOR_FIXTURES)) as SupervisorFixtureModule;
  return showcase(buildFixtureState(), supervisor);
}

async function demoSupervisor(vite: ViteDevServer, url: URL): Promise<unknown> {
  const fixtures = (await vite.ssrLoadModule(SUPERVISOR_FIXTURES)) as SupervisorFixtureModule;
  const goal = /^\/api\/supervisor\/goal\/(\d+)$/.exec(url.pathname)?.[1];
  if (goal !== undefined) return fixtures.fixtureSupervisorGoal(Date.now(), Number(goal));
  const talk = /^\/api\/supervisor\/goal\/(\d+)\/transcript$/.exec(url.pathname)?.[1];
  if (talk !== undefined)
    return fixtures.fixtureSupervisorTranscript(Date.now(), Number(talk), url.searchParams.get('session'));
  return { rows: [], more: false };
}

function demoApi(vite: ViteDevServer) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const url = new URL(req.url ?? '/', 'http://demo');
    if (!url.pathname.startsWith('/api/')) return next();
    if (req.method !== 'GET') {
      send(res, 409, { error: 'Demo cockpit — nothing is saved. Edit test/support/cockpitFixtures.ts instead.' });
      return;
    }
    if (url.pathname.startsWith('/api/supervisor/')) {
      demoSupervisor(vite, url).then(
        (body) => send(res, 200, body),
        (err: unknown) => send(res, 500, { error: (err as Error).message }),
      );
      return;
    }
    if (url.pathname !== '/api/state') {
      send(res, 404, { error: `The demo world has no data for ${url.pathname}` });
      return;
    }
    demoState(vite).then(
      (state) => send(res, 200, state),
      (err: unknown) => {
        vite.ssrFixStacktrace(err as Error);
        send(res, 500, { error: `Building the demo world failed: ${(err as Error).message}` });
      },
    );
  };
}

function acceptSocket(req: IncomingMessage, socket: Duplex): void {
  const key = req.headers['sec-websocket-key'];
  if (typeof key !== 'string') return void socket.destroy();
  const accept = createHash('sha1')
    .update(key + WS_GUID)
    .digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  socket.resume();
  socket.on('error', () => socket.destroy());
}

const demoPlugin: Plugin = {
  name: 'lubbdubb-demo',
  configureServer(vite) {
    vite.middlewares.use(demoApi(vite));
    vite.httpServer?.on('upgrade', (req: IncomingMessage, socket: Duplex) => {
      if (new URL(req.url ?? '/', 'http://demo').pathname === '/ws') acceptSocket(req, socket);
    });
    vite.watcher.add([FIXTURES, SUPERVISOR_FIXTURES]);
    vite.watcher.on('change', (file) => {
      if (file === FIXTURES || file === SUPERVISOR_FIXTURES) vite.ws.send({ type: 'full-reload' });
    });
  },
};

const vite = await createServer({
  configFile: resolve(import.meta.dirname, '../web/vite.config.ts'),
  mode: 'demo',
  plugins: [demoPlugin],
});
await vite.listen();
vite.printUrls();
console.log('[demo] the cockpit is showing the Inkwell Books fixture world — no harness behind it');
