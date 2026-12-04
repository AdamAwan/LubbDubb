import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { absentOr } from '../../schemaErrors.js';
import type { SurfaceReachInput } from '../../types.js';
import { PLACE_KEYS, USAGE_SUBJECTS, VERBS_BY_SUBJECT } from '../../usage/events.js';
import { checked } from '../validation.js';
import type { RouteContext } from './context.js';

// → docs/spec/16-http-api.md

export function register(app: FastifyInstance, { system }: RouteContext): void {
  const { store } = system;

  app.post(
    '/api/usage/events',
    checked({ body: UsageBatchBody }, async ({ body }) => {
      store.surfaceReach.recordSurfaceReach(body.events as SurfaceReachInput[]);
      store.surfaceReach.pruneSurfaceReach();
      return { ok: true };
    }),
  );
}

const BATCH_MAX = 500;

const UsageEventRow = z
  .object({
    subject: z.enum(USAGE_SUBJECTS as [string, ...string[]], {
      error: 'subject must be one of the registry’s subjects',
    }),
    verb: z.string(absentOr('verb must be one the subject offers')),
    place: z.enum(PLACE_KEYS as unknown as [string, ...string[]], {
      error: `place must be one of ${PLACE_KEYS.join(', ')}`,
    }),
    arrival: z.enum(['linked', 'direct'], { error: 'arrival must be linked or direct' }),
  })
  .refine(
    (row) => (VERBS_BY_SUBJECT[row.subject as keyof typeof VERBS_BY_SUBJECT] as readonly string[]).includes(row.verb),
    {
      message: 'verb must be one the subject offers',
    },
  );

const UsageBatchBody = z.object({
  events: z
    .array(UsageEventRow, absentOr('events must be an array of usage rows'))
    .max(BATCH_MAX, { message: `events must hold at most ${BATCH_MAX} rows` }),
});
