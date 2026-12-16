import type { FastifyInstance, FastifyReply } from 'fastify';
import type { RouteContext } from './context.js';
import type { OutcomesPage } from '../../wire.js';

// → docs/spec/outcomes.md#in-the-cockpit

export function register(app: FastifyInstance, { system }: RouteContext): void {
  const serve =
    (fresh: boolean) =>
    async (_req: unknown, reply: FastifyReply): Promise<OutcomesPage | FastifyReply> =>
      system.config.outcomesPage
        ? await system.outcomes.page({ fresh })
        : reply.code(404).send({ error: 'The Outcomes tab is off: set outcomesPage to turn it on.' });

  app.get('/api/outcomes', serve(false));
  app.post('/api/outcomes/read', serve(true));
}
