import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { openPrForIssue } from '../../dispatcher/issuePickup.js';
import { listRunCaptures } from '../../localQueue/captures.js';
import { localQueueOrigin, type LocalQueueDesk } from '../../localQueue/desk.js';
import { absentOr } from '../../schemaErrors.js';
import type { Store } from '../../store/store.js';
import type { System } from '../../system/system.js';
import { ENVIRONMENT_GOAL } from '../../supervisor/environment.js';
import { openCards } from '../../supervisor/wakeCards.js';
import type { LocalQueueEntry } from '../../types.js';
import type { LocalQueueEntryView, LocalQueueGlance, LocalQueuePayload } from '../../wire.js';
import { signed } from '../stateEnvironmentViews.js';
import { checked, optionalText } from '../validation.js';
import { localCaptureSignerFor } from './artifacts.js';
import type { RouteContext } from './context.js';

// → docs/spec/37-the-local-queue.md#in-the-cockpit

const RECENT = 20;

/** Where a run's captures are, and how their links are signed. */
export interface LocalCaptureFiles {
  validationRoot: string;
  sign: ((entry: string) => string) | undefined;
}

interface ViewContext extends LocalCaptureFiles {
  titles: ReadonlyMap<number, string>;
}

export function localQueueEntryView(entry: LocalQueueEntry, c: ViewContext): LocalQueueEntryView {
  const base = `/validation-captures/local/${encodeURIComponent(entry.id)}/`;
  const captures = listRunCaptures(c.validationRoot, entry).map((capture) => ({
    ...capture,
    url: signed(base + encodeURIComponent(capture.name), c.sign?.(entry.id)),
  }));
  return { ...entry, title: c.titles.get(entry.goal) ?? null, captures };
}

function localQueuePayload(
  store: Store,
  desk: LocalQueueDesk,
  policy: LocalQueuePayload['limits'] & { on: boolean; url: string },
  files: Omit<ViewContext, 'titles'>,
): LocalQueuePayload {
  const titles = new Map((store.world.getWorldBaseline()?.issues ?? []).map((i) => [i.number, i.title]));
  const c: ViewContext = { titles, ...files };
  const running = store.localQueue.running();
  const task = running === null ? null : store.tasks.findActiveTaskByOrigin(localQueueOrigin(running));
  const agents = task === null ? [] : store.agents.listAgentsForTasks([task.id]);
  const supervisor = store.supervisor.get(ENVIRONMENT_GOAL);
  return {
    on: policy.on,
    paused: desk.paused(),
    url: policy.url,
    limits: { startLimitMs: policy.startLimitMs, runLimitMs: policy.runLimitMs, stallLimitMs: policy.stallLimitMs },
    running:
      running === null
        ? null
        : {
            ...localQueueEntryView(running, c),
            answering: desk.answering(running),
            freeAtStart: desk.freeAtStart(running),
            costUsd: agents.length === 0 ? null : agents.reduce((sum, a) => sum + (a.costUsd ?? 0), 0),
            turns: agents.length === 0 ? null : agents.reduce((sum, a) => sum + (a.numTurns ?? 0), 0),
          },
    held: desk.held(),
    queued: store.localQueue.queued().map((e) => localQueueEntryView(e, c)),
    recent: store.localQueue.recent(RECENT).map((e) => localQueueEntryView(e, c)),
    supervisor: supervisor === null ? null : { notes: supervisor.notes, cards: openCards({ store }, ENVIRONMENT_GOAL) },
  };
}

const AddBody = z.object({
  issue: z.number(absentOr('issue is required — the goal number, e.g. 284', 'issue must be a number')).int().positive(),
  kind: z.enum(['test', 'preview', 'look']).optional(),
  why: optionalText('why'),
  ref: optionalText('ref'),
  show: optionalText('show'),
});

const IdParams = z.object({ id: z.string().min(1, 'an entry id is required') });

const ReasonBody = z.object({ reason: optionalText('reason') });

const PauseBody = z.object({ paused: z.boolean({ error: 'paused must be true or false' }) });

export function register(app: FastifyInstance, { system, hub, artifactKey }: RouteContext): void {
  const { store, localQueue: desk, config } = system;
  const files = {
    validationRoot: config.validationRoot,
    sign: artifactKey ? localCaptureSignerFor(artifactKey) : undefined,
  };
  const dirty = (): void => hub.broadcast({ type: 'dirty', sections: ['harness'] });

  app.get('/api/local-queue', () => localQueuePayload(store, desk, config.localQueue, files));

  app.post(
    '/api/local-queue',
    checked({ body: AddBody }, ({ body, reply }) => {
      if (!config.localQueue.on) return reply.code(400).send({ error: 'The local queue is off (localQueue.on).' });
      const kind = body.kind ?? 'test';
      if (body.show !== undefined && kind !== 'preview')
        return reply.code(400).send({ error: 'show is only for a preview (kind: "preview").' });
      const result = desk.request({
        ...operatorRequest(system, body.issue, kind, body.why ?? null),
        ...(body.ref === undefined ? {} : { ref: body.ref }),
        show: body.show ?? null,
      });
      dirty();
      return { ok: true, entry: result.entry, created: result.created };
    }),
  );

  app.post(
    '/api/local-queue/:id/remove',
    checked({ params: IdParams, body: ReasonBody }, ({ params, body, reply }) => {
      if (!desk.drop(params.id, body.reason ?? 'removed from the cockpit', 'the operator'))
        return reply.code(400).send({ error: 'That entry is not queued.' });
      dirty();
      return { ok: true };
    }),
  );

  app.post(
    '/api/local-queue/:id/requeue',
    checked({ params: IdParams, body: ReasonBody }, ({ params, body, reply }) => {
      const result = desk.requeue(params.id, body.reason ?? 'put back by the operator', true);
      if (!result.ok) return reply.code(400).send({ error: `It cannot be put back: ${result.why}.` });
      dirty();
      return { ok: true };
    }),
  );

  app.post(
    '/api/local-queue/stop',
    checked({ body: ReasonBody }, async ({ body, reply }) => {
      if (!(await desk.stop(body.reason ?? 'stopped from the cockpit')))
        return reply.code(400).send({ error: 'Nothing is running.' });
      dirty();
      return { ok: true };
    }),
  );

  app.post(
    '/api/local-queue/pause',
    checked({ body: PauseBody }, ({ body }) => {
      desk.setPaused(body.paused);
      dirty();
      return { ok: true, paused: body.paused };
    }),
  );

  app.post(
    '/api/local-queue/reorder',
    checked({ body: ReasonBody }, ({ reply }) => {
      if (!config.localQueue.on) return reply.code(400).send({ error: 'The local queue is off (localQueue.on).' });
      system.supervisor.events.enqueue({
        goal: ENVIRONMENT_GOAL,
        kind: 'local_queue',
        summary: 'The operator asked you to look at the order of the queue again.',
        payload: { what: 'reorder_asked' },
      });
      return { ok: true };
    }),
  );

  desk.on('changed', dirty);
}

const OPERATOR_WHY: Record<LocalQueueEntry['kind'], string> = {
  test: 'the operator asked for a local test',
  preview: 'the operator asked for a recording',
  look: 'the operator wants to look at it',
};

/** What the operator's press asks for: the goal's open pull request's branch, else the integration branch. */
export function operatorRequest(
  system: RouteContext['system'],
  goal: number,
  kind: LocalQueueEntry['kind'],
  why: string | null,
): Parameters<LocalQueueDesk['request']>[0] {
  const world = system.store.world.getWorldBaseline();
  const issue = world?.issues.find((i) => i.number === goal) ?? null;
  const pr = issue === null || world === null ? null : openPrForIssue(issue, world.pullRequests);
  return {
    goal,
    kind,
    items: [],
    ref: pr?.branch ?? system.config.defaultBranch,
    askedBy: 'operator',
    why: why ?? OPERATOR_WHY[kind],
  };
}

/** The top bar's chip, or null with the queue off. */
export function localQueueGlance(system: System): LocalQueueGlance | null {
  if (!system.config.localQueue.on) return null;
  return {
    running: system.store.localQueue.running()?.goal ?? null,
    waiting: system.store.localQueue.queued().length,
    paused: system.localQueue.paused(),
  };
}
