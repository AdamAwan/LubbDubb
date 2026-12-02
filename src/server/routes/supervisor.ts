import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { checked } from '../validation.js';
import type { RouteContext } from './context.js';
import type { SupervisorFeedPage, SupervisorGoalPayload } from '../../wire.js';
import { SECTION_FEED_ROWS, supervisorGoal } from '../stateSupervisor.js';

// → docs/spec/06-feed.md#streaming

function positiveInteger(name: string, max?: number): z.ZodType<number | undefined, unknown> {
  const message = max === undefined ? `${name} must be a positive whole number` : `${name} must be 1 to ${max}`;
  return z
    .string({ error: message })
    .optional()
    .refine((raw) => {
      if (raw === undefined) return true;
      const n = Number(raw);
      return /^\d+$/.test(raw) && n >= 1 && (max === undefined || n <= max);
    }, message)
    .transform((raw) => (raw === undefined ? undefined : Number(raw)));
}

const FeedQuery = z.object({
  goal: positiveInteger('goal'),
  before: positiveInteger('before'),
  limit: positiveInteger('limit', SECTION_FEED_ROWS),
});

const GoalParams = z.object({
  goal: z
    .string()
    .refine((raw) => /^\d+$/.test(raw) && Number(raw) >= 1, 'invalid goal number')
    .transform(Number),
});

export function register(app: FastifyInstance, { system }: RouteContext): void {
  const { store } = system;

  app.get(
    '/api/supervisor/feed',
    checked({ query: FeedQuery }, ({ query }): SupervisorFeedPage => {
      const limit = query.limit ?? SECTION_FEED_ROWS;
      const rows = store.supervisor.listFeed({ limit: limit + 1, goal: query.goal, before: query.before });
      return { rows: rows.slice(0, limit), more: rows.length > limit };
    }),
  );

  app.get(
    '/api/supervisor/goal/:goal',
    checked({ params: GoalParams }, ({ params }): SupervisorGoalPayload => supervisorGoal(store, params.goal)),
  );
}
