import { existsSync, readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DISCUSSIONS_OFF } from '../../discussions/discussionFile.js';
import { actOnItem, resortDrop, actOnLater, type InboxActionDeps } from '../../inbox/actions.js';
import { relatedLater } from '../../inbox/related.js';
import { ATTACHMENT_BODY_LIMIT, AttachmentsField, prepareAttachments } from '../../jobs/attachments.js';
import { failure } from '../../primitives.js';
import type { InboxPayload, LaterMatchesPayload } from '../../wire.js';
import { checked, IdParams, IssueNumberParams, optionalText } from '../validation.js';
import type { RouteContext } from './context.js';

// → docs/spec/16-http-api.md, docs/spec/16-inbox.md

const DropBody = z.object({
  text: z.string({ error: 'text must be a string' }).max(200_000, 'the text is over 200,000 characters').optional(),
  from: optionalText('from'),
  about: z.number({ error: 'about must be an issue number' }).int().positive().optional(),
  attachments: AttachmentsField,
});

const ItemParams = z.object({ id: z.string(), item: z.string() });

const ItemBody = z.object({
  action: z.enum(['accept', 'park', 'drop', 'ticketed', 'reopen'], { error: 'unknown action' }),
  home: z.number({ error: 'home must be an issue number' }).int().positive().optional(),
});

const LaterBody = z.object({
  action: z.enum(['move', 'drop', 'not-related'], { error: 'unknown action' }),
  number: z.number({ error: 'number must be an issue number' }).int().positive().optional(),
});

type Reply = { code(n: number): { send(b: unknown): unknown } };

interface Guarded {
  inbox: RouteContext['system']['inbox'];
  written: (what: string, run: () => unknown, reply: Reply) => unknown;
}

function guarded({ system }: RouteContext): Guarded {
  const { inbox, errors } = system;
  return {
    inbox,
    written: (what, run, reply) => {
      if (!inbox.enabled) return reply.code(409).send({ error: DISCUSSIONS_OFF });
      try {
        return run();
      } catch (error) {
        errors.record({ source: 'server', message: `Could not ${what}.`, detail: failure(error) });
        return reply.code(500).send({ error: `Could not ${what}: ${failure(error)}` });
      }
    },
  };
}

export function register(app: FastifyInstance, ctx: RouteContext): void {
  registerDrops(app, ctx);
  registerDropChanges(app, ctx);
  registerItems(app, ctx);
}

function registerDrops(app: FastifyInstance, ctx: RouteContext): void {
  const { system } = ctx;
  const { inbox, written } = guarded(ctx);
  app.get('/api/inbox', (): InboxPayload => ({
    enabled: inbox.enabled,
    sorter: system.inboxSorter !== null,
    drops: inbox.list(),
    later: inbox.readLater(),
    teams: system.teams === null || 'off' in system.teams ? system.teams : system.teams.status(),
  }));

  app.post('/api/inbox/teams/scan', (_req, reply) => {
    if (!inbox.enabled) return reply.code(409).send({ error: DISCUSSIONS_OFF });
    const { teams } = system;
    if (teams === null || 'off' in teams)
      return reply
        .code(409)
        .send({ error: `Teams is not set up as an inbox source${teams === null ? '' : `: ${teams.off}`}.` });
    return { ok: true, started: teams.scanNow() };
  });

  app.post(
    '/api/inbox',
    { bodyLimit: ATTACHMENT_BODY_LIMIT },
    checked({ body: DropBody }, ({ body, reply }) =>
      written(
        'save the drop',
        () => {
          const text = body.text?.trim() ?? '';
          const prepared = prepareAttachments(body.attachments);
          if (!prepared.ok) return reply.code(400).send({ error: prepared.error });
          if (text === '' && prepared.files.length === 0)
            return reply.code(400).send({ error: 'Paste some text or a screenshot first.' });
          const drop = inbox.create({
            text,
            from: body.from ?? null,
            about: body.about ?? null,
            images: prepared.files,
          });
          system.inboxSorter?.nudge();
          return { ok: true, drop };
        },
        reply,
      ),
    ),
  );

  app.get(
    '/api/inbox/:id/images/:file',
    checked({ params: z.object({ id: z.string(), file: z.string() }) }, ({ params, reply }) => {
      const drop = inbox.get(params.id);
      const image = drop?.images.find((i) => i.file === params.file);
      const path = drop && image ? inbox.imagePath(drop, image.file) : null;
      if (!image || path === null || !existsSync(path)) return reply.code(404).send({ error: 'no such image' });
      return reply.type(image.mime).send(readFileSync(path));
    }),
  );
}

function registerDropChanges(app: FastifyInstance, ctx: RouteContext): void {
  const { system } = ctx;
  const { inbox, written } = guarded(ctx);
  app.post(
    '/api/inbox/:id/again',
    checked({ params: IdParams }, ({ params, reply }) =>
      written(
        'sort the drop again',
        () => {
          const done = resortDrop(inbox, params.id);
          if (!done.ok) return reply.code(done.status).send({ error: done.error });
          system.inboxSorter?.nudge();
          return { ok: true };
        },
        reply,
      ),
    ),
  );

  app.post(
    '/api/inbox/:id/remove',
    checked({ params: IdParams }, ({ params, reply }) =>
      written(
        'remove the drop',
        () => (inbox.remove(params.id) ? { ok: true } : reply.code(404).send({ error: 'There is no such drop.' })),
        reply,
      ),
    ),
  );
}

function registerItems(app: FastifyInstance, ctx: RouteContext): void {
  const { system, hub } = ctx;
  const { inbox, written } = guarded(ctx);
  const deps = (): InboxActionDeps => ({
    inbox,
    discussions: system.discussions,
    issues: system.store.world.getWorldBaseline()?.issues ?? [],
    containerTypes: system.config.issueContainerTypes,
  });
  app.post(
    '/api/inbox/:id/items/:item',
    checked({ params: ItemParams, body: ItemBody }, ({ params, body, reply }) =>
      written(
        'settle the item',
        () => {
          const done = actOnItem(deps(), params.id, params.item, body.action, body.home);
          if (!done.ok) return reply.code(done.status).send({ error: done.error });
          if (body.action === 'accept') hub.broadcast({ type: 'dirty', sections: ['goals', 'queue'] });
          return { ok: true, drop: done.value };
        },
        reply,
      ),
    ),
  );

  app.post(
    '/api/inbox/later/:id',
    checked({ params: IdParams, body: LaterBody }, ({ params, body, reply }) =>
      written(
        'change the Later item',
        () => {
          const done = actOnLater(deps(), params.id, body.action, body.number);
          if (!done.ok) return reply.code(done.status).send({ error: done.error });
          if (body.action === 'move') hub.broadcast({ type: 'dirty', sections: ['goals', 'queue'] });
          return { ok: true };
        },
        reply,
      ),
    ),
  );

  app.get(
    '/api/inbox/related/:number',
    checked({ params: IssueNumberParams }, ({ params }): LaterMatchesPayload => {
      const issues = system.store.world.getWorldBaseline()?.issues ?? [];
      const issue = issues.find((i) => i.number === params.number);
      if (!inbox.enabled || issue === undefined) return { matches: [] };
      const feature = issue.parent ? { number: issue.parent.number, title: issue.parent.title } : null;
      const goal = { number: issue.number, title: issue.title, feature };
      system.inboxMatcher?.want(goal);
      return { matches: relatedLater(inbox.readLater(), goal, inbox.readJudgements()[goal.number]) };
    }),
  );
}
