import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DISCUSSION_AUTHORS, DISCUSSIONS_OFF, type DiscussionSubject } from '../../discussions/discussionFile.js';
import { readDiscussion } from '../../discussions/related.js';
import { knownDiscussionSubject } from '../../discussions/subject.js';
import { goalMergedPrs } from '../../environments/landings.js';
import { watchOutcomeKey, watchOutcomeNote } from '../../environments/watchOutcome.js';
import { issueOrigin } from '../../plans/planning.js';
import type { DiscussionEntry } from '../../types.js';
import type { DiscussionReading } from '../../wire.js';
import { goalWatchOutcome, readGoalWatchRecords } from '../stateEnvironmentViews.js';
import { checked, IssueNumberParams } from '../validation.js';
import type { RouteContext } from './context.js';
import { proofItemNote } from '../../supervisor/proofItems.js';

// → docs/spec/http-api.md, docs/spec/discussions.md#in-the-cockpit

const EntryParams = IssueNumberParams.extend({ id: z.string().min(1) });

const ProofItemParams = IssueNumberParams.extend({ itemId: z.string().min(1, 'itemId is required') });

export function register(app: FastifyInstance, ctx: RouteContext): void {
  const { system, hub } = ctx;
  app.get(
    '/api/discussions/:number',
    { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
    checked({ params: IssueNumberParams }, ({ params }): DiscussionReading => {
      const issues = system.store.world.getWorldBaseline()?.issues ?? [];
      return readDiscussion(system.discussions, issues, params.number, system.config.issueContainerTypes).reading;
    }),
  );

  /** → docs/spec/inbox.md#private-until-shared */
  app.post(
    '/api/discussions/:number/entries/:id/share',
    checked({ params: EntryParams }, ({ params, reply }) => {
      if (!system.discussions.enabled) return reply.code(409).send({ error: DISCUSSIONS_OFF });
      const shared = system.discussions.share(params.number, params.id.replace(/^\^/, ''));
      if (!shared.ok) return reply.code(409).send({ error: shared.error });
      hub.broadcast({ type: 'dirty', sections: ['goals', 'queue'] });
      return { ok: true, entry: shared.entry, path: shared.path };
    }),
  );

  /** → docs/spec/post-merge.md#discussing-an-outcome */
  app.post(
    '/api/discussions/:number/watch-outcome',
    checked({ params: IssueNumberParams }, ({ params, reply }) => {
      if (!system.discussions.enabled) return reply.code(409).send({ error: DISCUSSIONS_OFF });
      const { store, config } = system;
      const world = store.world.getWorldBaseline();
      const found = knownDiscussionSubject(
        system.discussions,
        world?.issues ?? [],
        params.number,
        config.issueContainerTypes,
      );
      if (!found.ok) return reply.code(404).send({ error: found.error });
      const goal = readGoalWatchRecords(store, issueOrigin(params.number));
      const outcome = goalWatchOutcome(config.environments, goal);
      if (outcome?.discussable !== true)
        return reply.code(409).send({
          error: 'only a watch that made something worse, or could not tell, is put to a discussion',
        });
      const body = watchOutcomeNote({
        outcome,
        checks: goal.checks,
        windows: goal.windows,
        environments: config.environments,
        pullRequests: goalMergedPrs(goal.goalRef, store.environments.listGoalLandings(), world),
      });
      const note = addWatchNote(ctx, found.subject, watchOutcomeKey(outcome, goal.windows), body);
      return note.ok ? note : reply.code(500).send({ error: note.error });
    }),
  );

  /** → docs/spec/post-merge.md#the-operator-edits-or-reads-an-item */
  app.post(
    '/api/issues/:number/proof-plan/items/:itemId/discuss',
    checked({ params: ProofItemParams }, ({ params, reply }) => {
      if (!system.discussions.enabled) return reply.code(409).send({ error: DISCUSSIONS_OFF });
      const { store, config } = system;
      const plan = store.supervisor.newestProofPlan(params.number);
      const item = plan?.items.find((i) => i.id === params.itemId);
      if (plan === null || item === undefined)
        return reply.code(404).send({ error: `no proof item ${params.itemId} on that goal` });
      const found = knownDiscussionSubject(
        system.discussions,
        store.world.getWorldBaseline()?.issues ?? [],
        params.number,
        config.issueContainerTypes,
      );
      if (!found.ok) return reply.code(404).send({ error: found.error });
      const { key, body } = proofItemNote(
        params.number,
        plan.version,
        item,
        store.supervisor.listEvidence(params.number),
      );
      const note = addWatchNote(ctx, found.subject, key, body);
      return note.ok ? note : reply.code(500).send({ error: note.error });
    }),
  );
}

/** One `LubbDubb (watch)` note per key: a press whose key a watch note already carries answers that note. */
function addWatchNote(
  { system, hub }: RouteContext,
  subject: DiscussionSubject,
  key: string,
  body: string,
): { ok: true; entry: DiscussionEntry; path: string } | { ok: false; error: string } {
  const doc = system.discussions.read(subject.number);
  const already = doc?.entries.find((e) => e.author === DISCUSSION_AUTHORS.watch && e.body.includes(key));
  if (doc !== null && already !== undefined) return { ok: true, entry: already, path: doc.path };
  const written = system.discussions.add(subject, { kind: 'note', body, author: DISCUSSION_AUTHORS.watch });
  if (!written.ok) return written;
  hub.broadcast({ type: 'dirty', sections: ['goals', 'queue'] });
  return { ok: true, entry: written.entry, path: written.path };
}
