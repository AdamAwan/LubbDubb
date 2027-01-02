import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { resolve } from 'node:path';
import { createServer, type Plugin, type ViteDevServer } from 'vite';
import { demoAnswer, storyStep, type DemoFixtures } from './demoWorld.js';

// → docs/spec/development.md#the-demo-cockpit

const FIXTURES = resolve(import.meta.dirname, '../test/support/cockpitFixtures.ts');
const SUPERVISOR_FIXTURES = resolve(import.meta.dirname, '../test/support/supervisorFixtures.ts');
const SUPPORT = resolve(import.meta.dirname, '../test/support');
const ROUTES = resolve(SUPPORT, 'demoRoutes.ts');
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

async function loadFixtures(vite: ViteDevServer): Promise<DemoFixtures> {
  const [{ buildFixtureState }, supervisor, { demoRoutes, demoReading, demoStory }] = (await Promise.all([
    vite.ssrLoadModule(FIXTURES),
    vite.ssrLoadModule(SUPERVISOR_FIXTURES),
    vite.ssrLoadModule(ROUTES),
  ])) as [
    Pick<DemoFixtures, 'buildFixtureState'>,
    Omit<DemoFixtures, 'buildFixtureState' | 'routes' | 'reading' | 'story' | 'town'>,
    { demoRoutes: DemoFixtures['routes']; demoReading: DemoFixtures['reading']; demoStory: DemoFixtures['story'] },
  ];
  return { buildFixtureState, ...supervisor, routes: demoRoutes, reading: demoReading, story: demoStory, town: true };
}

function demoApi(vite: ViteDevServer) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const url = new URL(req.url ?? '/', 'http://demo');
    if (!url.pathname.startsWith('/api/')) return next();
    loadFixtures(vite).then(
      (fixtures) => {
        const { status, body } = demoAnswer(fixtures, req.method ?? 'GET', url, storyStep(req.headers.cookie));
        send(res, status, body);
      },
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
    vite.watcher.add(SUPPORT);
    vite.watcher.on('change', (file) => {
      if (file.startsWith(SUPPORT)) vite.ws.send({ type: 'full-reload' });
    });
  },
};

const vite = await createServer({
  configFile: resolve(import.meta.dirname, '../web/vite.config.ts'),
  mode: 'demo',
  plugins: [demoPlugin],
  ...(process.env.PORT ? { server: { port: Number(process.env.PORT), strictPort: true } } : {}),
});
await vite.listen();
vite.printUrls();
console.log('[demo] the cockpit is showing the Inkwell Books fixture world — no harness behind it');
