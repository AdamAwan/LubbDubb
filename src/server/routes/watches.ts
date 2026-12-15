import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { watchWindowMs } from '../../environments/watchWindow.js';
import { issueOrigin } from '../../plans/planning.js';
import { WatchCheckSchema, watchCheckInput } from '../../validation/watchDocument.js';
import { watchSourceRefusal } from '../../environments/watchSource.js';
import { checked, IssueNumberParams } from '../validation.js';
import type { RouteContext } from './context.js';
import { editProofItem, proofItemNote, readProofItemNow } from '../../supervisor/proofItems.js';
import { DISCUSSION_AUTHORS, DISCUSSIONS_OFF } from '../../discussions/discussionFile.js';
import { knownDiscussionSubject } from '../../discussions/subject.js';
import type { SupervisorDeps } from '../../supervisor/deps.js';
import type { ProofItemEditPayload, ProofItemReadPayload } from '../../wire.js';

// → docs/spec/http-api.md

export function register(app: FastifyInstance, ctx: RouteContext): void {
  const { system, hub } = ctx;
  const { store } = system;

  const CheckParams = IssueNumberParams.extend({ checkId: z.string().min(1, 'checkId is required') });

  app.put(
    '/api/issues/:number/watch/checks/:checkId',
    checked({ params: CheckParams, body: WatchCheckSchema }, async ({ params, body, reply }) => {
      if (body.id !== params.checkId)
        return reply.code(400).send({ error: `the body declares "${body.id}" and the path names "${params.checkId}"` });
      const input = watchCheckInput(body, 0);
      const refusal = watchSourceRefusal(system.config.environments, input);
      if (refusal !== null) return reply.code(400).send({ error: refusal });
      const origin = issueOrigin(params.number);
      const check = store.watches.saveOperatorWatch(origin, input);
      hub.broadcast({ type: 'world:changed' });
      const dryRun = await system.watch.run(origin);
      hub.broadcast({ type: 'world:changed' });
      return { ok: true, check, dryRun };
    }),
  );

  app.delete(
    '/api/issues/:number/watch/checks/:checkId',
    checked({ params: CheckParams }, ({ params, reply }) => {
      const gone = store.watches.deleteGoalWatch(issueOrigin(params.number), params.checkId);
      if (!gone) return reply.code(404).send({ error: 'no such check on that goal' });
      hub.broadcast({ type: 'world:changed' });
      return { ok: true };
    }),
  );

  registerAuthoredWatch(app, ctx);
  registerWatchAsks(app, ctx);
  registerProofItems(app, ctx);

  const ExtendParams = IssueNumberParams.extend({ environment: z.string().min(1, 'environment is required') });

  app.post(
    '/api/issues/:number/watch/:environment/extend',
    checked({ params: ExtendParams }, ({ params, reply }) => {
      const environment = system.config.environments.find((e) => e.name === params.environment);
      if (environment?.watch === undefined)
        return reply
          .code(409)
          .send({ error: 'that environment declares no watch, so a window there could ask nothing' });
      const window = system.watchAsks.extend(
        issueOrigin(params.number),
        params.environment,
        new Date(Date.now() + watchWindowMs(environment)).toISOString(),
      );
      if (window === null) return reply.code(404).send({ error: 'no watch window on that goal and environment' });
      hub.broadcast({ type: 'world:changed' });
      return { ok: true, window };
    }),
  );
}

/** The operator's two answers to the assessor's watch. → docs/spec/post-merge.md#the-operator-accepts-the-set */
function registerAuthoredWatch(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store } = system;
  app.post(
    '/api/issues/:number/watch/accept',
    checked({ params: IssueNumberParams }, ({ params, reply }) => {
      const origin = issueOrigin(params.number);
      const record = store.watches.acceptWatchPlan(origin);
      if (record === null)
        return reply.code(409).send({ error: 'that goal has no written watch waiting to be accepted' });
      system.watchAsks.askBaselines(origin);
      hub.broadcast({ type: 'world:changed' });
      return { ok: true, watch: record };
    }),
  );

  const SendBackBody = z.object({
    words: z
      .string({ error: 'words is required — say what the next author should do differently' })
      .trim()
      .min(1, 'words is required — say what the next author should do differently'),
  });

  app.post(
    '/api/issues/:number/watch/send-back',
    checked({ params: IssueNumberParams, body: SendBackBody }, ({ params, body, reply }) => {
      const record = store.watches.sendBackWatchPlan(issueOrigin(params.number), body.words);
      if (record === null)
        return reply.code(409).send({ error: 'that goal has no written watch waiting to be accepted' });
      hub.broadcast({ type: 'world:changed' });
      return { ok: true, watch: record };
    }),
  );
}

/**
 * A person's answer to a reading only they can take, pasted on its bench row — through the object the
 * desktop `watch_reading` tool answers through. → docs/spec/post-merge.md#a-source-only-the-operator-can-run
 */
function registerWatchAsks(app: FastifyInstance, { system, hub }: RouteContext): void {
  const AskParams = z.object({ id: z.string().min(1, 'id is required') });
  const AnswerBody = z.object({
    answer: z
      .string({ error: "answer is required — the rows the query returned, as JSON, or a measure's one number" })
      .trim()
      .min(1, "answer is required — the rows the query returned, as JSON, or a measure's one number"),
    presence: z.string().optional(),
  });
  app.post(
    '/api/watch-asks/:id/answer',
    checked({ params: AskParams, body: AnswerBody }, ({ params, body, reply }) => {
      const answered = system.watchAsks.answer(params.id, { answer: body.answer, presence: body.presence ?? null });
      if (!answered.ok) return reply.code(answered.status).send({ error: answered.error });
      hub.broadcast({ type: 'world:changed' });
      return { ok: true, recorded: answered.recorded };
    }),
  );
}

const ProofItemParams = IssueNumberParams.extend({ itemId: z.string().min(1, 'itemId is required') });

const ProofItemBody = z.object({
  what: z.string({ error: 'what is required' }),
  how: z.string({ error: 'how is required' }),
  passWhen: z.string({ error: 'passWhen is required' }),
  seenWhen: z.string().optional(),
});

/** The Watch tab's three presses on a proof item. → docs/spec/post-merge.md#the-operator-edits-or-reads-an-item */
function registerProofItems(app: FastifyInstance, { system, hub }: RouteContext): void {
  const deps = (): SupervisorDeps => system.supervisor.deps;

  app.put(
    '/api/issues/:number/proof-plan/items/:itemId',
    checked({ params: ProofItemParams, body: ProofItemBody }, ({ params, body, reply }) => {
      const edited = editProofItem(deps(), params.number, params.itemId, body);
      if (!edited.ok) return reply.code(edited.status).send({ error: edited.error });
      hub.broadcast({ type: 'dirty' });
      return { ok: true, version: edited.plan.version } satisfies ProofItemEditPayload;
    }),
  );

  app.post(
    '/api/issues/:number/proof-plan/items/:itemId/read-now',
    checked({ params: ProofItemParams }, ({ params, reply }) => {
      const read = readProofItemNow(deps(), params.number, params.itemId, deps().now());
      if (!read.ok) return reply.code(read.status).send({ error: read.error });
      if (read.by === 'harness') system.supervisor.standingReads.run();
      hub.broadcast({ type: 'dirty' });
      return { ok: true, by: read.by } satisfies ProofItemReadPayload;
    }),
  );

  app.post(
    '/api/issues/:number/proof-plan/items/:itemId/discuss',
    checked({ params: ProofItemParams }, ({ params, reply }) => {
      if (!system.discussions.enabled) return reply.code(409).send({ error: DISCUSSIONS_OFF });
      const { store, config } = system;
      const found = knownDiscussionSubject(
        system.discussions,
        store.world.getWorldBaseline()?.issues ?? [],
        params.number,
        config.issueContainerTypes,
      );
      if (!found.ok) return reply.code(404).send({ error: found.error });
      const item = store.supervisor.newestProofPlan(params.number)?.items.find((i) => i.id === params.itemId);
      if (item === undefined) return reply.code(404).send({ error: `no proof item ${params.itemId} on that goal` });
      const body = proofItemNote(params.number, item, store.supervisor.listEvidence(params.number));
      const written = system.discussions.add(found.subject, { kind: 'note', body, author: DISCUSSION_AUTHORS.watch });
      if (!written.ok) return reply.code(500).send({ error: written.error });
      hub.broadcast({ type: 'dirty', sections: ['goals', 'queue'] });
      return { ok: true, entry: written.entry, path: written.path };
    }),
  );
}
