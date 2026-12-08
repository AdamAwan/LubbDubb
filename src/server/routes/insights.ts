import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { FindingActedPayload, InsightsPagePayload, LabelDecidedPayload } from '../../wire.js';
import { actOnFinding } from '../../insights/findingActs.js';
import { decideLabel, LABEL_QUESTIONS } from '../../insights/labels.js';
import { readInsightsPage } from '../../insights/readInsights.js';
import { watchLabelFor } from '../../watchLabels.js';
import { checked, optionalText, requiredText } from '../validation.js';
import type { RouteContext } from './context.js';

// → docs/spec/25-insights.md

const ActBody = z.object({
  subject: requiredText('subject required'),
  action: requiredText('action required'),
});

const DecideBody = z.object({
  question: z.enum(LABEL_QUESTIONS, { error: `question must be one of ${LABEL_QUESTIONS.join(', ')}` }),
  name: requiredText('name required'),
  decision: z.enum(['approve', 'reject'], { error: "decision must be 'approve' or 'reject'" }),
  into: optionalText('into'),
});

export function register(app: FastifyInstance, { system, hub }: RouteContext): void {
  app.get(
    '/api/insights',
    async () => ({ page: readInsightsPage(system.store, system.config, Date.now()) }) satisfies InsightsPagePayload,
  );

  app.post(
    '/api/insights/findings/act',
    checked({ body: ActBody }, async ({ body, reply }) => {
      const now = Date.now();
      const { findings } = readInsightsPage(system.store, system.config, now);
      const outcome = await actOnFinding(
        {
          store: system.store,
          events: system.supervisor.events,
          filing: system.filing,
          watchLabel: watchLabelFor(system.config.labelPrefix),
          config: system.config,
          now,
        },
        findings,
        body.subject,
        body.action,
      );
      if (!outcome.ok) {
        if (outcome.status === 502)
          system.errors.record({ source: 'provider', message: `opening a goal from a finding: ${outcome.error}` });
        return reply.code(outcome.status).send({ error: outcome.error });
      }
      if (outcome.steered) {
        hub.broadcast({ type: 'world:changed' });
        system.harness.startCycle('manual');
      }
      return {
        ok: true,
        acted: { action: outcome.act.action, at: outcome.act.actedAt },
        ticketRef: outcome.ticketRef,
      } satisfies FindingActedPayload;
    }),
  );

  app.post(
    '/api/insights/labels/decide',
    checked({ body: DecideBody }, ({ body, reply }) => {
      const { question, name, decision, into } = body;
      if (decision === 'reject' && into === undefined)
        return reply.code(400).send({ error: 'into required: where the rejected label folds' });
      const decided = decideLabel(
        { store: system.store, projectLabels: system.config.insights.labels },
        decision === 'approve' ? { question, name, decision } : { question, name, decision, into: into! },
      );
      if (!decided.ok) return reply.code(decided.status).send({ error: decided.error });
      return { ok: true, relabelled: decided.relabelled } satisfies LabelDecidedPayload;
    }),
  );
}
