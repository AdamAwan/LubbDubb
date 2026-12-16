import type { FastifyInstance, FastifyReply } from 'fastify';
import type { RouteContext } from './context.js';
import type { OutcomesPage } from '../../wire.js';

// → docs/spec/outcomes.md#in-the-cockpit

export function register(app: FastifyInstance, { system }: RouteContext): void {
  const off = (reply: FastifyReply): FastifyReply =>
    reply.code(404).send({ error: 'The Outcomes tab is off: set outcomesPage to turn it on.' });

  app.get('/api/outcomes', async (_req, reply) => {
    if (!system.config.outcomesPage) return off(reply);
    return (await system.outcomes.page()) satisfies OutcomesPage;
  });

  app.post('/api/outcomes/read', async (_req, reply) => {
    if (!system.config.outcomesPage) return off(reply);
    return (await system.outcomes.page({ fresh: true })) satisfies OutcomesPage;
  });
}
