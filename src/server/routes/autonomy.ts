import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { SwitchBody } from '../../autonomy/autonomy.js';
import type { AutonomyPayload } from '../../wire.js';
import { checked, integerParam, requiredText } from '../validation.js';
import type { RouteContext } from './context.js';

// → docs/spec/autonomy.md#in-the-cockpit

const PassParams = z.object({ id: integerParam('pass id') });

const SpotCheckBody = z.object({ seen: z.number().int().nullable().optional() });

const SendBackBody = z.object({
  note: requiredText('note is required — say what was wrong, so the work has something to go on'),
});

export function register(app: FastifyInstance, { system, hub }: RouteContext): void {
  const autonomy = system.supervisor.deps.autonomy;

  app.get('/api/autonomy', (): AutonomyPayload => autonomy.reading());

  app.post(
    '/api/autonomy/switch',
    checked({ body: SwitchBody }, ({ body }): AutonomyPayload => {
      if (autonomy.setSwitch(body.kind, body.signOff, body.state) !== null) hub.broadcast({ type: 'dirty' });
      return autonomy.reading();
    }),
  );

  app.post(
    '/api/autonomy/spot-check',
    checked({ body: SpotCheckBody }, ({ body }): AutonomyPayload => {
      autonomy.spotChecked(body.seen);
      hub.broadcast({ type: 'dirty' });
      return autonomy.reading();
    }),
  );

  app.post(
    '/api/autonomy/passes/:id/send-back',
    checked({ params: PassParams, body: SendBackBody }, ({ params, body, reply }) => {
      const sent = autonomy.sendBackPass(params.id, body.note);
      if (!sent.ok) return reply.code(sent.code).send({ error: sent.error });
      hub.broadcast({ type: 'world:changed' });
      return autonomy.reading();
    }),
  );
}
