import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { checked, positiveInteger } from '../validation.js';
import type { RouteContext } from './context.js';
import type { StandupsPage, StandupStarted } from '../../wire.js';

// → docs/spec/17-standup.md#the-record

const MAX_STANDUPS = 50;

const StandupsQuery = z.object({ limit: positiveInteger('limit', MAX_STANDUPS) });

export function register(app: FastifyInstance, { system }: RouteContext): void {
  app.get(
    '/api/standups',
    checked({ query: StandupsQuery }, ({ query }): StandupsPage => ({
      standups: system.store.standups.listStandups(query.limit ?? 10),
      available: system.standup !== null,
    })),
  );

  app.post('/api/standups', async (_req, reply) => {
    if (system.standup === null) return reply.code(409).send({ error: 'No standup turn can be launched here.' });
    const started = system.standup.writeNow();
    if (!started.ok) return reply.code(409).send({ error: started.why });
    return reply.code(202).send({ id: started.id } satisfies StandupStarted);
  });
}
