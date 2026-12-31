import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { correctGuidance } from '../../supervisor/guidance/guidance.js';
import { checked, integerParam } from '../validation.js';
import type { RouteContext } from './context.js';
import type { GuidancePayload } from '../../wire.js';

// → docs/spec/guidance.md#in-the-cockpit

const SHOWN = 50;
const CORRECTION_MAX = 2000;

const GuidanceQuery = z.object({ goal: integerParam('goal').optional() });
const GuidanceParams = z.object({ id: integerParam('guidance id') });
const CorrectBody = z.object({
  correction: z
    .string({ error: 'correction must be a string' })
    .trim()
    .min(1, 'correction must not be empty')
    .max(CORRECTION_MAX, `correction must be at most ${CORRECTION_MAX} characters`),
});

export function register(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, harness } = system;

  app.get(
    '/api/guidance',
    checked({ query: GuidanceQuery }, ({ query }): GuidancePayload => ({
      guidance: query.goal === undefined ? store.guidance.recent(SHOWN) : store.guidance.ofGoal(query.goal, SHOWN),
    })),
  );

  app.post(
    '/api/guidance/:id/correct',
    checked({ params: GuidanceParams, body: CorrectBody }, ({ params, body, reply }) => {
      const guidance = correctGuidance(system.supervisor.deps, params.id, body.correction);
      if (guidance === null) return reply.code(404).send({ error: `no supervisor’s word with id ${params.id}` });
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, guidance };
    }),
  );
}
