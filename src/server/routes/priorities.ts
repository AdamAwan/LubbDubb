import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { checked, positiveInteger } from '../validation.js';
import type { RouteContext } from './context.js';
import type { PrioritiesPage } from '../../wire.js';

// → docs/spec/14-priorities.md#the-record

const MAX_RANKINGS = 50;

const PrioritiesQuery = z.object({ limit: positiveInteger('limit', MAX_RANKINGS) });

export function register(app: FastifyInstance, { system }: RouteContext): void {
  app.get(
    '/api/priorities',
    checked({ query: PrioritiesQuery }, ({ query }): PrioritiesPage => ({
      rankings: system.store.rankings.listRankings(query.limit ?? 10),
    })),
  );
}
