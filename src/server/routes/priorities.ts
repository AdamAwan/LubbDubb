import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { checked } from '../validation.js';
import type { RouteContext } from './context.js';
import type { PrioritiesPage } from '../../wire.js';

// → docs/spec/14-priorities.md#the-record

const MAX_RANKINGS = 50;

const PrioritiesQuery = z.object({
  limit: z
    .string({ error: `limit must be 1 to ${MAX_RANKINGS}` })
    .optional()
    .refine(
      (raw) => raw === undefined || (/^\d+$/.test(raw) && Number(raw) >= 1 && Number(raw) <= MAX_RANKINGS),
      `limit must be 1 to ${MAX_RANKINGS}`,
    )
    .transform((raw) => (raw === undefined ? 10 : Number(raw))),
});

export function register(app: FastifyInstance, { system }: RouteContext): void {
  app.get(
    '/api/priorities',
    checked({ query: PrioritiesQuery }, ({ query }): PrioritiesPage => ({
      rankings: system.store.rankings.listRankings(query.limit),
    })),
  );
}
