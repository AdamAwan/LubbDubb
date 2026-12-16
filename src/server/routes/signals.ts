import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isStale } from '../../signals/message.js';
import { checked, positiveInteger } from '../validation.js';
import type { RouteContext } from './context.js';
import type { SignalsPage, SignalsRefreshStarted } from '../../wire.js';

// → docs/spec/signals.md#in-the-cockpit

const MAX_REFRESHES = 50;

const SignalsQuery = z.object({ limit: positiveInteger('limit', MAX_REFRESHES) });

export function register(app: FastifyInstance, { system }: RouteContext): void {
  app.get(
    '/api/signals',
    checked({ query: SignalsQuery }, ({ query }): SignalsPage => {
      const now = new Date();
      const scripts = system.signals?.scriptsBySignal() ?? new Map<string, string>();
      return {
        signals: system.store.signals
          .listSignals()
          .map((s) => ({ ...s, stale: isStale(s, now), script: scripts.get(s.name) ?? null })),
        refreshes: system.store.signals.listRefreshes(query.limit ?? 10),
        available: system.signals !== null,
      };
    }),
  );

  app.post('/api/signals/refresh', async (_req, reply) => {
    if (system.signals === null) return reply.code(409).send({ error: 'No signals turn can be launched here.' });
    const started = system.signals.refreshNow();
    if (!started.ok) return reply.code(409).send({ error: started.why });
    return reply.code(202).send({ id: started.id } satisfies SignalsRefreshStarted);
  });
}
