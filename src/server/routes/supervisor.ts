import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { checked } from '../validation.js';
import type { RouteContext } from './context.js';
import type {
  SupervisorFeedPage,
  SupervisorGoalPayload,
  SupervisorTranscriptPayload,
  TracePayload,
} from '../../wire.js';
import { buildTrace } from '../trace.js';
import { goalSessions, SECTION_FEED_ROWS, supervisorGoal } from '../stateSupervisor.js';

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

const TraceQuery = z.object({
  of: z
    .string({ error: 'of must name task:<id>, decision:<id> or pick:<id>' })
    .regex(/^(task|decision|pick):.+$/, 'of must name task:<id>, decision:<id> or pick:<id>'),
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
      const sessions = goalSessions(store, params.goal);
      const session = query.session ?? sessions[0]?.sessionId ?? null;
      if (query.session !== undefined && !sessions.some((s) => s.sessionId === query.session)) {
        return reply.code(400).send({ error: `session ${query.session} is not one of goal #${params.goal}'s` });
      }
      const entries = session === null ? null : await system.supervisor.transcripts.read(session);
      const payload: SupervisorTranscriptPayload = { goal: params.goal, session, entries };
      return payload;
    }),
  );

  app.get(
    '/api/trace',
    checked({ query: TraceQuery }, ({ query, reply }) => {
      const trace: TracePayload | null = buildTrace(store, query.of);
      if (trace === null) return reply.code(404).send({ error: `nothing to trace for ${query.of}` });
      return trace;
    }),
  );
}
