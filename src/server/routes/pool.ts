import type { FastifyInstance } from 'fastify';
import type { PoolStatePayload } from '../../wire.js';
import type { RouteContext } from './context.js';

// → docs/spec/16-http-api.md

export function register(app: FastifyInstance, { system }: RouteContext): void {
  const { store } = system;

  app.get('/api/pool', async () => {
    return {
      status: system.pool?.status() ?? null,
      fleets: store.pool.listPoolFleets(),
    } satisfies PoolStatePayload;
  });
}
