import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { cooldownLift } from '../../dispatcher/dispatchCooldown.js';
import { supervisorMenus } from '../../supervisor/menus.js';
import { checked, IssueNumberParams } from '../validation.js';
import type { RouteContext } from './context.js';

// → docs/spec/03-moves.md#lifting-a-cooldown

export function register(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, harness } = system;
  const LiftBody = z.object({ origins: z.array(z.string().min(1)).min(1, 'origins must name at least one origin') });
  app.post(
    '/api/issues/:number/lift-cooldown',
    checked({ params: IssueNumberParams, body: LiftBody }, async ({ params, body, reply }) => {
      const cooling = new Set([
        ...(harness.upcoming?.items ?? []).filter((i) => i.status === 'cooldown').map((i) => i.origin),
        ...supervisorMenus(store)
          .menuFor(params.number)
          .flatMap((m) => (m.held === 'cooldown' && m.origin !== undefined ? [m.origin] : [])),
      ]);
      const stale = body.origins.filter((o) => !cooling.has(o));
      if (stale.length > 0) return reply.code(400).send({ error: `not on cooldown now: ${stale.join(', ')}` });
      for (const origin of body.origins) {
        store.decisions.recordDecision({
          cycleId: `human:lift-cooldown:${params.number}`,
          action: cooldownLift(origin, params.number),
          outcome: 'executed',
          detail: `You lifted the cooldown on ${origin} for #${params.number}; it may run at the next cycle.`,
        });
      }
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, lifted: body.origins };
    }),
  );
}
