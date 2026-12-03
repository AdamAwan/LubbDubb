import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { checked } from '../validation.js';
import type { RouteContext } from './context.js';
import type { SupervisorFeedPage, SupervisorGoalPayload, SupervisorTranscriptPayload } from '../../wire.js';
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

const TranscriptQuery = z.object({
  session: z.string().optional(),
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

  app.get(
    '/api/supervisor/goal/:goal/transcript',
    checked({ params: GoalParams, query: TranscriptQuery }, async ({ params, query, reply }) => {
      const sessions = store.supervisor.listSessions(params.goal);
      const session = query.session ?? sessions[0]?.sessionId ?? null;
      if (query.session !== undefined && !sessions.some((s) => s.sessionId === query.session)) {
        return reply.code(400).send({ error: `session ${query.session} is not one of goal #${params.goal}'s` });
      }
      const entries = session === null ? null : await system.supervisor.transcripts.read(session);
      const payload: SupervisorTranscriptPayload = { goal: params.goal, sessions, session, entries };
      return payload;
    }),
  );
}
