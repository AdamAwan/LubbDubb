import { existsSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { absentOr } from '../../schemaErrors.js';
import type { StateSection } from '../../wire.js';
import type {
  CiPolicyPayload,
  HealthPayload,
  ConfigPreviewPayload,
  ConfigSavePayload,
  McpChannelPayload,
  PromptsPayload,
  RunningConfigPayload,
} from '../../wire.js';
import { describeCiPolicy } from '../../ci/describeCiPolicy.js';
import { loadConfigFromText, projectConfigLayer, type Config } from '../../config/config.js';
import { diffConfig } from '../../config/configApply.js';
import { configField, envOverride, fieldValueRefusal } from '../../config/configFields.js';
import { configRevision, editConfigText, readConfigText, writeConfigText } from '../../config/configFile.js';
import { describeRunningConfig } from '../runningConfig.js';
import { buildStateSections, buildStateSnapshot, STATE_SECTIONS } from '../stateSnapshot.js';
import { checked } from '../validation.js';
import type { RouteContext } from './context.js';

// → docs/spec/16-http-api.md

const StateQuery = z.object({
  sections: z
    .string()
    .optional()
    .transform((raw, ctx) => {
      if (raw === undefined) return undefined;
      const named = raw
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part !== '');
      const unknown = named.filter((part) => !(STATE_SECTIONS as readonly string[]).includes(part));
      if (unknown.length > 0) {
        ctx.addIssue({
          code: 'custom',
          message: `unknown state section(s): ${unknown.join(', ')} — known: ${STATE_SECTIONS.join(', ')}`,
        });
        return z.NEVER;
      }
      return new Set(named as StateSection[]);
    }),
});

const ConfigSaveBody = z.object({
  set: z.record(z.string(), z.unknown(), { error: 'set must be an object of path → value' }).optional(),
  clear: z.array(z.string(), { error: 'clear must be a list of paths' }).optional(),
  baseline: z.string(absentOr('baseline is required', 'baseline must be a string')),
});
const ConfigPreviewBody = z.object({
  set: z.record(z.string(), z.unknown(), { error: 'set must be an object of path → value' }).optional(),
  clear: z.array(z.string(), { error: 'clear must be a list of paths' }).optional(),
  text: z.string({ error: 'text must be a string' }).optional(),
  baseline: z.string(absentOr('baseline is required', 'baseline must be a string')),
});
const ConfigRawBody = z.object({
  text: z.string(absentOr('text is required', 'text must be a string')),
  baseline: z.string(absentOr('baseline is required', 'baseline must be a string')),
});
const RestartBody = z.object({
  interrupt: z.boolean({ error: 'interrupt must be a boolean' }).optional(),
});

export function register(app: FastifyInstance, ctx: RouteContext): void {
  const { config } = ctx.system;
  registerStateRoute(app, ctx);
  registerReadRoutes(app, ctx);
  registerConfigWriteRoutes(app, ctx);
  registerRestartRoute(app, ctx);

  app.get('/api/ci-policy', async () => ({ policy: describeCiPolicy(config) }) satisfies CiPolicyPayload);

  app.get(
    '/api/health',
    async () => ({ ok: true, runtime: ctx.system.runtimeHealth.reading() }) satisfies HealthPayload,
  );
}

function registerStateRoute(
  app: FastifyInstance,
  {
    system,
    artifactSigner,
    attachmentSigner,
    localValidationFileSigner,
    validationCaptureSigner,
    remoteCaptureSigner,
    remoteRecordingSigner,
    setup,
  }: RouteContext,
): void {
  app.get(
    '/api/state',
    checked({ query: StateQuery }, async ({ query }) =>
      system.runtimeHealth.timings.timeStateBuild(query.sections === undefined ? 'whole' : 'sections', (part) =>
        query.sections === undefined
          ? buildStateSnapshot(
              system,
              {
                artifactSigner,
                attachmentSigner,
                localValidationFileSigner,
                validationCaptureSigner,
                remoteCaptureSigner,
                remoteRecordingSigner,
                setup: setup.latest,
              },
              part,
            )
          : buildStateSections(
              system,
              query.sections,
              {
                artifactSigner,
                attachmentSigner,
                localValidationFileSigner,
                validationCaptureSigner,
                remoteCaptureSigner,
                remoteRecordingSigner,
                setup: setup.latest,
              },
              part,
            ),
      ),
    ),
  );
}

function registerReadRoutes(app: FastifyInstance, { system }: RouteContext): void {
  const { config, errors, liveConfig, updates } = system;
  const filePath = system.configFile;
  const projectPath = system.projectConfigFile;

  function projectLayer(): Partial<Config> {
    try {
      return projectConfigLayer(projectPath);
    } catch (err) {
      errors.record({ source: 'server', message: `Failed to read ${projectPath}: ${(err as Error).message}` });
      return {};
    }
  }

  app.get(
    '/api/prompts',
    async () =>
      ({
        dir: config.promptTemplatesDir ?? null,
        templates: system.prompts.describe(),
      }) satisfies PromptsPayload,
  );

  app.get(
    '/api/config',
    async () =>
      ({
        groups: describeRunningConfig(config, projectLayer()),
        file: filePath,
        projectFile: existsSync(projectPath) ? projectPath : null,
        text: readConfigText(filePath),
        revision: configRevision(readConfigText(filePath)),
        pending: liveConfig.pending(),
        canRestart: updates.onHandoff !== null,
      }) satisfies RunningConfigPayload,
  );

  app.get(
    '/api/mcp',
    async () =>
      ({
        running: system.desktop.running(),
        credentialPath: system.desktop.credentialPath(),
        tools: system.desktop.advertised(),
      }) satisfies McpChannelPayload,
  );
}

function registerConfigWriteRoutes(app: FastifyInstance, ctx: RouteContext): void {
  const { config } = ctx.system;
  const filePath = ctx.system.configFile;

  app.post(
    '/api/config',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    checked({ body: ConfigSaveBody }, async ({ body, reply }) => {
      if (Object.keys(body.set ?? {}).length === 0 && (body.clear ?? []).length === 0) {
        return reply.code(400).send({ error: 'nothing to save: neither set nor clear named a field' });
      }
      const prepared = prepare(filePath, body.baseline, { set: body.set, clear: body.clear });
      if (!prepared.ok) return reply.code(prepared.status).send({ error: prepared.error });

      const result = commit(ctx, prepared.text, prepared.next);
      if ('failed' in result) return reply.code(500).send({ error: result.failed });
      return result;
    }),
  );

  app.post(
    '/api/config/preview',
    { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },
    checked({ body: ConfigPreviewBody }, async ({ body, reply }) => {
      const prepared = prepare(filePath, body.baseline, {
        set: body.set,
        clear: body.clear,
        ...(body.text !== undefined ? { text: body.text } : {}),
      });
      if (!prepared.ok) return reply.code(prepared.status).send({ error: prepared.error });
      return {
        ok: true,
        text: prepared.text,
        changes: diffConfig(config, prepared.next),
      } satisfies ConfigPreviewPayload;
    }),
  );

  app.post(
    '/api/config/raw',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    checked({ body: ConfigRawBody }, async ({ body, reply }) => {
      const prepared = prepare(filePath, body.baseline, { text: body.text });
      if (!prepared.ok) return reply.code(prepared.status).send({ error: prepared.error });

      const result = commit(ctx, prepared.text, prepared.next);
      if ('failed' in result) return reply.code(500).send({ error: result.failed });
      return result;
    }),
  );
}

function registerRestartRoute(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, updates, agents, runtimeControl } = system;

  app.post(
    '/api/config/restart',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    checked({ body: RestartBody }, async ({ body, reply }) => {
      const handoff = updates.onHandoff;
      if (!handoff) {
        return reply.code(409).send({
          error:
            'This harness was not started by the supervisor, so nothing here can restart it. ' +
            'Restart it the way you started it — the pending changes are what it will come back on.',
        });
      }
      const live = store.agents.countLiveAgents();
      if (live > 0 && !body.interrupt) {
        return reply.code(409).send({
          error: `${live} agent(s) are still running — wait for the fleet to drain, or restart with interrupt to stop them now (they come back on the next boot).`,
        });
      }
      runtimeControl.apply({ paused: true });
      if (live > 0) agents.interruptAll();
      hub.broadcast({ type: 'dirty' });
      handoff();
      return { ok: true };
    }),
  );
}

type Prepared = { ok: true; text: string; next: Config } | { ok: false; status: number; error: string };

function prepare(
  filePath: string,
  baseline: string,
  edits: { set?: Record<string, unknown>; clear?: readonly string[]; text?: string },
): Prepared {
  const current = readConfigText(filePath);
  if (configRevision(current) !== baseline) {
    return {
      ok: false,
      status: 409,
      error: `${filePath} changed since this was loaded — reload before saving.`,
    };
  }

  let candidate: string;
  if (edits.text !== undefined) {
    candidate = edits.text;
  } else {
    const set = edits.set ?? {};
    for (const path of [...Object.keys(set), ...(edits.clear ?? [])]) {
      const refusal = fieldEditRefusal(path, set);
      if (refusal) return { ok: false, status: 400, error: refusal };
    }
    try {
      candidate = editConfigText(current, { set, clear: edits.clear ?? [] });
    } catch (err) {
      return { ok: false, status: 400, error: `${filePath} could not be edited: ${(err as Error).message}` };
    }
  }

  try {
    return { ok: true, text: candidate, next: loadConfigFromText(candidate, filePath) };
  } catch (err) {
    return { ok: false, status: 400, error: (err as Error).message };
  }
}

function fieldEditRefusal(path: string, set: Record<string, unknown>): string | null {
  const field = configField(path);
  if (!field) return `${path} is not a configurable field`;
  if (field.access === 'fileOnly') {
    return `${path} is edited in the file, not here`;
  }
  const env = envOverride(field);
  if (env) {
    return `${path} is set by ${env} in this harness's environment, which beats the file`;
  }
  return Object.hasOwn(set, path) ? fieldValueRefusal(field, set[path]) : null;
}

function commit({ system, hub }: RouteContext, text: string, next: Config): ConfigSavePayload | { failed: string } {
  const { errors, liveConfig } = system;
  const filePath = system.configFile;
  try {
    writeConfigText(filePath, text);
  } catch (err) {
    errors.record({ source: 'server', message: `Failed to write ${filePath}: ${(err as Error).message}` });
    return { failed: `${filePath} could not be written: ${(err as Error).message}` };
  }
  const changes = liveConfig.apply(next);
  hub.broadcast({ type: 'config:changed' });
  return { ok: true, revision: configRevision(text), changes, pending: liveConfig.pending() };
}
