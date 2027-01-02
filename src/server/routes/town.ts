import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { TownRefusal } from '../../town/keeper.js';
import { checked, integerParam, IssueNumberParams, optionalText, requiredText } from '../validation.js';
import type { RouteContext } from './context.js';

// → docs/spec/robot-town.md#routes

export function register(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { town } = system;

  const answer = <T extends { ok: true }>(result: T | TownRefusal, reply: Refuser) => {
    if (!result.ok) return reply.code(result.status).send({ error: result.error });
    hub.broadcast({ type: 'dirty' });
    return result;
  };

  app.get('/api/town', async (_req, reply) => {
    const result = town.view();
    return result.ok ? result.view : reply.code(result.status).send({ error: result.error });
  });

  const PickBody = z.object({
    goal: z.number('goal must be a number'),
    thing: requiredText('thing is required'),
  });
  app.post(
    '/api/town/pick',
    checked({ body: PickBody }, async ({ body, reply }) => answer(town.pick(body.goal, body.thing), reply)),
  );

  const RobotParams = z.object({ id: integerParam('robot') });
  const RobotBody = z.object({ name: optionalText('name'), outfit: optionalText('outfit') });
  app.post(
    '/api/town/robots/:id',
    checked({ params: RobotParams, body: RobotBody }, async ({ params, body, reply }) =>
      answer(town.editRobot(params.id, body), reply),
    ),
  );

  const BuyBody = z.object({
    kind: z.enum(['outfit', 'theme'], 'kind must be outfit or theme'),
    item: requiredText('item is required'),
  });
  app.post(
    '/api/town/buy',
    checked({ body: BuyBody }, async ({ body, reply }) => answer(town.buy(body.kind, body.item), reply)),
  );

  app.post('/api/town/toy', async (_req, reply) => {
    const result = town.toy();
    if (!result.ok) return reply.code(result.status).send({ error: result.error });
    hub.broadcast({ type: 'dirty' });
    return { toy: result.toy, name: result.name };
  });

  const IslandParams = z.object({ id: z.string() });
  const ThemeBody = z.object({ theme: requiredText('theme is required') });
  app.post(
    '/api/town/islands/:id/theme',
    checked({ params: IslandParams, body: ThemeBody }, async ({ params, body, reply }) =>
      answer(town.setTheme(params.id, body.theme), reply),
    ),
  );

  const RoofBody = z.object({ roof: requiredText('roof is required') });
  app.post(
    '/api/town/features/:number/roof',
    checked({ params: IssueNumberParams, body: RoofBody }, async ({ params, body, reply }) =>
      answer(town.setRoof(params.number, body.roof), reply),
    ),
  );
}

interface Refuser {
  code(status: number): { send(body: { error: string }): unknown };
}
