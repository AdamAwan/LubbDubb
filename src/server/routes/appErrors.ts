import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type {
  AppErrorDetail,
  AppErrorDismissPayload,
  AppErrorSearchPayload,
  AppErrorSnoozePayload,
  AppErrorsPayload,
  AppErrorTriagePressPayload,
} from '../../wire.js';
import {
  dismissAppErrorGoal,
  fileAppErrorBug,
  reopenAppErrorTicket,
  snoozeAppError,
  type AppErrorFilingDeps,
  type PressOutcome,
} from '../../appErrors/filing.js';
import { issueWatchContext } from '../../issueWatch.js';
import { checked, requiredText } from '../validation.js';
import type { RouteContext } from './context.js';

// → docs/spec/http-api.md, docs/spec/app-errors.md#on-the-wire, docs/spec/app-errors.md#the-presses,
//   docs/spec/app-errors.md#agent-triage

const GroupBody = z.object({
  environment: requiredText('environment is required'),
  fingerprint: requiredText('fingerprint is required'),
  investigate: z.boolean({ error: 'investigate must be a boolean' }).optional(),
  unsearched: z.boolean({ error: 'unsearched must be a boolean' }).optional(),
  confirmGuess: z.boolean({ error: 'confirmGuess must be a boolean' }).optional(),
});

const GroupQuery = z.object({
  environment: requiredText('environment is required'),
  fingerprint: requiredText('fingerprint is required'),
});

const ErrorKey = requiredText('key is required').refine(
  (key) => key.startsWith('err:'),
  'key must be an app error key (err:…)',
);

const KeyBody = z.object({ key: ErrorKey });

const DismissBody = z.object({ key: ErrorKey, goalRef: requiredText('goalRef is required') });

const SnoozeBody = z.object({
  key: ErrorKey,
  days: z
    .number({ error: 'days must be a number of days, or null to ignore for good' })
    .int({ error: 'days must be a whole number' })
    .min(1, { error: 'days must be at least 1' })
    .max(365, { error: 'days must be at most 365' })
    .nullable(),
});

export function register(app: FastifyInstance, ctx: RouteContext): void {
  const { system, hub } = ctx;
  const { store, config, errors, sink } = system;
  const current = (): Promise<AppErrorsPayload> => system.appErrorPayloads.read(Date.now());
  const deps = (): AppErrorFilingDeps => ({
    tracker: system.appErrorTracker,
    filing: system.filing,
    prompts: system.prompts,
    watch: issueWatchContext({ store, connector: sink, errors, config }),
    current,
  });

  /** A press: what it did is broadcast, a refusal is its status, and a tracker that throws is a 502 on the log. */
  const pressRoute =
    <B>(what: string, work: (body: B) => Promise<PressOutcome>) =>
    async ({ body, reply }: { body: B; reply: FastifyReply }) => {
      let outcome: PressOutcome;
      try {
        outcome = await work(body);
      } catch (err) {
        const message = `the tracker refused the ${what}: ${(err as Error).message}`;
        errors.record({ source: 'server', message });
        outcome = { ok: false, status: 502, error: message };
      }
      if (!outcome.ok) return reply.code(outcome.status).send({ error: outcome.error });
      hub.broadcast({ type: 'world:changed' });
      return outcome;
    };

  app.get(
    '/api/app-errors',
    checked({}, (): Promise<AppErrorsPayload> => current()),
  );

  app.get(
    '/api/app-errors/detail',
    checked({ query: GroupQuery }, ({ query, reply }): AppErrorDetail | FastifyReply => {
      const detail = store.appErrors.getDetail(query.environment, query.fingerprint);
      return detail ?? reply.code(404).send({ error: 'no such error group' });
    }),
  );

  app.post(
    '/api/app-errors/file-bug',
    checked(
      { body: GroupBody },
      pressRoute('bug', (body: z.infer<typeof GroupBody>) =>
        fileAppErrorBug(deps(), {
          ...body,
          investigate: body.investigate ?? false,
          unsearched: body.unsearched ?? false,
          confirmGuess: body.confirmGuess ?? false,
        }),
      ),
    ),
  );

  app.post(
    '/api/app-errors/reopen',
    checked(
      { body: KeyBody },
      pressRoute('reopen', (body: z.infer<typeof KeyBody>) => reopenAppErrorTicket(deps(), sink, body.key)),
    ),
  );

  app.post(
    '/api/app-errors/search',
    checked({ body: KeyBody }, async ({ body, reply }) => {
      if (!system.appErrorTracker.searchable())
        return reply.code(409).send({ error: 'no tracker this deployment files into can be searched by key' });
      const search = (await system.appErrorTracker.search([body.key])).get(body.key)!;
      return { ok: true, search } satisfies AppErrorSearchPayload;
    }),
  );

  app.post(
    '/api/app-errors/dismiss',
    checked({ body: DismissBody }, ({ body, reply }) => {
      const outcome = dismissAppErrorGoal(store.appErrorTickets, body.key, body.goalRef, new Date().toISOString());
      if (!outcome.ok) return reply.code(outcome.status).send({ error: outcome.error });
      return { ok: true, goalRef: outcome.goalRef } satisfies AppErrorDismissPayload;
    }),
  );

  registerSnooze(app, ctx);

  registerTriage(app, ctx);
}

/** Snooze, Ignore and un-snooze. → docs/spec/app-errors.md#snooze-and-ignore */
function registerSnooze(app: FastifyInstance, { system }: RouteContext): void {
  const { store } = system;
  app.post(
    '/api/app-errors/snooze',
    checked({ body: SnoozeBody }, ({ body }) => {
      const snooze = snoozeAppError(store.appErrorTickets, body.key, body.days, Date.now());
      return { ok: true, snooze } satisfies AppErrorSnoozePayload;
    }),
  );

  app.post(
    '/api/app-errors/unsnooze',
    checked({ body: KeyBody }, ({ body, reply }) => {
      if (!store.appErrorTickets.unsnooze(body.key))
        return reply.code(404).send({ error: `${body.key} is not snoozed` });
      return { ok: true, snooze: null } satisfies AppErrorSnoozePayload;
    }),
  );
}

/** The Triage press: one group into a run of its own, whatever its link or the day's cap. */
function registerTriage(app: FastifyInstance, { system, hub }: RouteContext): void {
  app.post(
    '/api/app-errors/triage',
    checked({ body: GroupQuery }, async ({ body, reply }) => {
      let outcome;
      try {
        outcome = await system.appErrorTriage.request(body.environment, body.fingerprint);
      } catch (err) {
        const message = `the triage run could not be assembled: ${(err as Error).message}`;
        system.errors.record({ source: 'server', message });
        return reply.code(502).send({ error: message });
      }
      if (!outcome.ok) return reply.code(outcome.status).send({ error: outcome.refusal });
      hub.broadcast({ type: 'world:changed' });
      return { ok: true, runId: outcome.run.id } satisfies AppErrorTriagePressPayload;
    }),
  );
}
