import Fastify, { type FastifyInstance } from 'fastify';
import { apiUrl, LOOPBACK_HOSTS } from './apiUrl.js';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import rateLimit from '@fastify/rate-limit';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { System } from '../system/system.js';
import { Hub } from './hub.js';
import { authRefusalHint, createAuthThrottle, describeAuthAttempt, guardRequest, resolveCockpitToken } from './auth.js';
import { debugLog } from '../debug.js';
import type { RouteContext, RouteModule } from './routes/context.js';
import { register as registerAgents } from './routes/agents.js';
import { register as registerAutonomy } from './routes/autonomy.js';
import {
  artifactSignerFor,
  attachmentSignerFor,
  localValidationFileSignerFor,
  remoteCaptureLinkSignerFor,
  remoteCaptureSignerFor,
  remoteRecordingSignerFor,
  validationCaptureSignerFor,
  register as registerArtifacts,
} from './routes/artifacts.js';
import { register as registerControl } from './routes/control.js';
import { register as registerDiscussions } from './routes/discussions.js';
import { register as registerEscalations } from './routes/escalations.js';
import { register as registerFaultReports } from './routes/faultReports.js';
import { register as registerFeatures } from './routes/features.js';
import { register as registerHumanTasks } from './routes/humanTasks.js';
import { register as registerInsights } from './routes/insights.js';
import { register as registerStepIns } from './routes/stepIns.js';
import { register as registerGuidance } from './routes/guidance.js';
import { register as registerHandled } from './routes/handled.js';
import { register as registerInbox } from './routes/inbox.js';
import { register as registerListen } from './routes/listen.js';
import { register as registerIssues } from './routes/issues.js';
import { register as registerCooldowns } from './routes/cooldowns.js';
import { register as registerJobs } from './routes/jobs.js';
import { register as registerLocalRun } from './routes/localRun.js';
import { register as registerLocalQueue } from './routes/localQueue.js';
import { register as registerLocalValidation } from './routes/localValidation.js';
import { register as registerPlugin } from './routes/plugin.js';
import { register as registerPets } from './routes/pets.js';
import { register as registerTown } from './routes/town.js';
import { register as registerPool } from './routes/pool.js';
import { register as registerPlans } from './routes/plans.js';
import { register as registerPrDescriptions } from './routes/prDescriptions.js';
import { register as registerPrs } from './routes/prs.js';
import { register as registerReadings } from './routes/readings.js';
import { register as registerRemoteValidation } from './routes/remoteValidation.js';
import { register as registerAppErrors } from './routes/appErrors.js';
import { register as registerBotPrs } from './routes/botPrs.js';
import { register as registerSearch } from './routes/search.js';
import { register as registerSetup } from './routes/setup.js';
import { register as registerSchedules } from './routes/schedules.js';
import { register as registerSupervisor } from './routes/supervisor.js';
import { register as registerPriorities } from './routes/priorities.js';
import { register as registerStandups } from './routes/standups.js';
import { register as registerSignals } from './routes/signals.js';
import { register as registerOutcomes } from './routes/outcomes.js';
import { register as registerSourceReads } from './routes/sourceReads.js';
import { register as registerTickets } from './routes/tickets.js';
import { register as registerUpgrade } from './routes/upgrade.js';
import { register as registerUpstreamFiling } from './routes/upstreamFiling.js';
import { register as registerUsage } from './routes/usage.js';
import { register as registerStacks } from './routes/stacks.js';
import { register as registerState } from './routes/state.js';
import { register as registerWatches } from './routes/watches.js';
import { register as registerValidation } from './routes/validation.js';
import { register as registerWork } from './routes/work.js';

// → docs/spec/http-api.md#shape

const ROUTE_MODULES: RouteModule[] = [
  registerState,
  registerAgents,
  registerAppErrors,
  registerArtifacts,
  registerAutonomy,
  registerBotPrs,
  registerControl,
  registerCooldowns,
  registerDiscussions,
  registerEscalations,
  registerFaultReports,
  registerFeatures,
  registerGuidance,
  registerStepIns,
  registerHandled,
  registerHumanTasks,
  registerInsights,
  registerInbox,
  registerIssues,
  registerJobs,
  registerListen,
  registerLocalRun,
  registerLocalQueue,
  registerLocalValidation,
  registerPlugin,
  registerPets,
  registerTown,
  registerPool,
  registerPlans,
  registerPrDescriptions,
  registerPrs,
  registerReadings,
  registerRemoteValidation,
  registerSchedules,
  registerSearch,
  registerSetup,
  registerStacks,
  registerSupervisor,
  registerPriorities,
  registerStandups,
  registerSignals,
  registerOutcomes,
  registerSourceReads,
  registerTickets,
  registerUpgrade,
  registerUpstreamFiling,
  registerUsage,
  registerValidation,
  registerWatches,
  registerWork,
];

function clientRefusalStatus(err: unknown): number | null {
  const status = (err as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : null;
}

interface BuiltApp {
  app: FastifyInstance;
  hub: Hub;
  cockpitUrl: string | null;
  tokenPath: string | null;
  apiUrl: string;
}

function installFailureHandling(app: FastifyInstance, system: System): void {
  app.setErrorHandler((err: unknown, req, reply) => {
    const message = err instanceof Error ? err.message : String(err);
    const status = clientRefusalStatus(err);
    if (status !== null) return reply.code(status).send({ error: message });
    system.errors.record({
      source: 'server',
      message: `${req.method} ${req.url} failed: ${message}`,
      detail: err instanceof Error ? (err.stack ?? null) : null,
    });
    return reply.code(500).send({ error: message });
  });

  app.addHook('onResponse', async (req, reply) => {
    if (req.method !== 'POST' || reply.statusCode >= 400) return;
    try {
      system.pets.scan();
    } catch (err) {
      system.errors.record({ source: 'server', message: `Pet scan failed: ${(err as Error).message}` });
    }
  });
}

async function serveCockpitBuild(app: FastifyInstance): Promise<void> {
  const distDir = resolve(process.cwd(), 'web/dist');
  if (existsSync(distDir)) {
    await app.register(fastifyStatic, {
      root: distDir,
      setHeaders: (res, path) => res.header('cache-control', cockpitCacheControl(path)),
    });
    app.setNotFoundHandler((req, reply) => {
      if (!wantsAppShell(req.url)) return reply.code(404).send({ error: 'not found' });
      return reply.sendFile('index.html');
    });
  }
}

function routeContext(system: System, hub: Hub, artifactKey: Buffer | null): RouteContext {
  return {
    system,
    hub,
    artifactKey,
    setup: system.setupReading,
    artifactSigner: artifactKey ? artifactSignerFor(artifactKey) : undefined,
    attachmentSigner: artifactKey ? attachmentSignerFor(artifactKey) : undefined,
    localValidationFileSigner: artifactKey ? localValidationFileSignerFor(artifactKey) : undefined,
    validationCaptureSigner: artifactKey ? validationCaptureSignerFor(artifactKey) : undefined,
    remoteCaptureSigner: artifactKey ? remoteCaptureSignerFor(artifactKey) : undefined,
    remoteRecordingSigner: artifactKey ? remoteRecordingSignerFor(artifactKey) : undefined,
  };
}

function installCaptureLinks(system: System, artifactKey: Buffer | null): void {
  // The one link the harness puts somewhere it cannot reach. The desk is built before this app is, so
  // the signer is installed rather than constructed — and a deployment that has declared no address
  // for itself gets a comment carrying the prose alone.
  // → docs/spec/remote-validation.md#posting-the-screen-to-the-ticket
  const linkBase = system.config.remoteValidation.captureLinkBase;
  if (linkBase !== null) {
    const sign = artifactKey ? remoteCaptureLinkSignerFor(artifactKey) : null;
    system.remoteValidation.linkCapturesWith((runId, rowId) => {
      const path = `/validation-captures/run/${encodeURIComponent(runId)}/${encodeURIComponent(rowId)}`;
      const url = `${linkBase.replace(/\/+$/, '')}${path}`;
      return sign ? `${url}?tk=${encodeURIComponent(sign(runId, rowId))}` : url;
    });
  }
}

export async function buildApp(system: System): Promise<BuiltApp> {
  const app = Fastify({ logger: false });
  const hub = new Hub(system);

  const auth = system.config.auth.enabled ? resolveCockpitToken(system.config.auth.tokenFile) : null;
  if (auth) {
    const requireLoopbackHost = LOOPBACK_HOSTS.has(system.config.host);
    const throttle = createAuthThrottle();
    let refused = false;
    app.addHook('onRequest', async (req, reply) => {
      const now = Date.now();
      const attempt = {
        url: req.url,
        host: req.headers.host,
        origin: req.headers.origin,
        authorization: req.headers.authorization,
        queryToken:
          typeof (req.query as { t?: unknown } | undefined)?.t === 'string'
            ? (req.query as { t: string }).t
            : undefined,
      };
      const verdict = guardRequest(attempt, {
        token: auth.token,
        requireLoopbackHost,
        throttle,
        key: req.ip,
        now,
      });
      if (verdict.ok) return;
      const summary = `${verdict.code} ${verdict.error} — ${describeAuthAttempt(attempt)}`;
      if (refused) {
        debugLog('auth', summary);
      } else {
        refused = true;
        const hint = authRefusalHint(attempt);
        system.errors.record({
          source: 'server',
          message: 'cockpit refused a request — the first of this run',
          detail: [
            JSON.stringify(summary),
            ...(hint ? [hint] : []),
            'Set LUBBDUBB_DEBUG=1 to log every refusal, not just the first.',
          ].join('\n'),
        });
      }
      if (req.headers.upgrade) {
        reply.header('connection', 'close');
        reply.raw.once('finish', () => reply.raw.socket?.destroy());
      }
      return reply.code(verdict.code).send({ error: verdict.error });
    });
  }

  await app.register(websocket);
  await app.register(rateLimit, { global: false });

  const { config } = system;

  const artifactKey = auth ? randomBytes(32) : null;

  installFailureHandling(app, system);

  app.register(async (scoped) => {
    scoped.get('/ws', { websocket: true }, (socket) => {
      hub.add(socket);
      socket.on('message', (raw) => hub.handleClientMessage(socket, raw.toString()));
      socket.send(JSON.stringify({ type: 'dirty' }));
    });
  });

  const ctx = routeContext(system, hub, artifactKey);
  for (const registerRoutes of ROUTE_MODULES) registerRoutes(app, ctx);

  installCaptureLinks(system, artifactKey);

  await serveCockpitBuild(app);

  const url = apiUrl(config);
  return {
    app,
    hub,
    cockpitUrl: auth ? `${url}/#t=${auth.token}` : null,
    tokenPath: auth?.source === 'minted' ? auth.path : null,
    apiUrl: url,
  };
}

export function cockpitCacheControl(path: string): string {
  return /[\\/]assets[\\/][^\\/]+$/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache';
}

export function wantsAppShell(url: string): boolean {
  const path = url.split(/[?#]/)[0] ?? '/';
  if (path.startsWith('/api') || path.startsWith('/ws')) return false;
  return !path.slice(path.lastIndexOf('/') + 1).includes('.');
}
