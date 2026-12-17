import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type {
  FindingActedPayload,
  InsightsPagePayload,
  LabelDecidedPayload,
  UpstreamSentPayload,
  UpstreamSuggestionPayload,
} from '../../wire.js';
import { FaultReporter } from '../../faultReports/sources.js';
import { readUpstreamSuggestion, sendUpstreamSuggestion } from '../../faultReports/upstreamSuggestions.js';
import { failure } from '../../primitives.js';
import { installRoot } from '../../selfUpdate/buildStanding.js';
import { actOnFinding } from '../../insights/findingActs.js';
import { decideLabel, LABEL_QUESTIONS } from '../../insights/labels.js';
import { readInsightsPage } from '../../insights/readInsights.js';
import type { OutcomesTrace } from '../../insights/rightWork.js';
import { watchLabelFor } from '../../watchLabels.js';
import { checked, optionalText, requiredText } from '../validation.js';
import type { RouteContext } from './context.js';

// → docs/spec/insights.md

const ActBody = z.object({
  subject: requiredText('subject required'),
  action: requiredText('action required'),
});

const SubjectBody = z.object({ subject: requiredText('subject required') });
const SubjectQuery = z.object({ subject: requiredText('subject required') });

const DecideBody = z.object({
  question: z.enum(LABEL_QUESTIONS, { error: `question must be one of ${LABEL_QUESTIONS.join(', ')}` }),
  name: requiredText('name required'),
  decision: z.enum(['approve', 'reject'], { error: "decision must be 'approve' or 'reject'" }),
  into: optionalText('into'),
});

/** The Outcomes page's kept reading; off, the desk is not asked at all. → docs/spec/insights.md#right-work */
function traceOf(system: RouteContext['system']): OutcomesTrace {
  if (!system.config.outcomesPage) return { state: 'off' };
  const kept = system.outcomes.traced();
  return kept === null ? { state: 'no_reading' } : { state: 'read', ...kept };
}

export function register(app: FastifyInstance, { system, hub }: RouteContext): void {
  registerFleetLook(app, system);
  app.get(
    '/api/insights',
    async () =>
      ({
        page: readInsightsPage(system.store, system.config, Date.now(), true, traceOf(system)),
        pool: system.pool?.insights() ?? null,
      }) satisfies InsightsPagePayload,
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

/** The fleet's look now, and its suggestions for LubbDubb. → docs/spec/insights.md#raising-it-on-lubbdubb */
function registerFleetLook(app: FastifyInstance, system: RouteContext['system']): void {
  const root = installRoot();
  const reporter = root === null ? null : new FaultReporter(root, system.config);
  const suggestion = (subject: string) =>
    readUpstreamSuggestion(
      { store: system.store, config: system.config, reporter, skills: system.supervisor.deps.skills, now: Date.now() },
      subject,
    );

  app.post('/api/insights/look', async (_req, reply) => {
    const started = await system.supervisor.fleetLook.now();
    if (!started.ok) return reply.code(409).send({ error: started.error });
    return reply.code(202).send({ ok: true });
  });

  app.get(
    '/api/insights/upstream',
    checked({ query: SubjectQuery }, async ({ query, reply }) => {
      try {
        const read = await suggestion(query.subject);
        if (!read.ok) return reply.code(read.status).send({ error: read.error });
        return { suggestion: read.suggestion, unavailable: null } satisfies UpstreamSuggestionPayload;
      } catch (err) {
        const message = failure(err);
        system.errors.record({ source: 'server', message: `composing a suggestion for LubbDubb failed: ${message}` });
        return { suggestion: null, unavailable: `composing it failed: ${message}` } satisfies UpstreamSuggestionPayload;
      }
    }),
  );

  app.post(
    '/api/insights/upstream',
    checked({ body: SubjectBody }, async ({ body, reply }) => {
      const read = await suggestion(body.subject);
      if (!read.ok) return reply.code(read.status).send({ error: read.error });
      if (read.suggestion.withheld !== null) return reply.code(409).send({ error: read.suggestion.withheld });
      try {
        const url = await sendUpstreamSuggestion(system.upstream, read.suggestion);
        return { ok: true, url } satisfies UpstreamSentPayload;
      } catch (err) {
        const message = failure(err);
        system.errors.record({ source: 'provider', message: `sending a suggestion to LubbDubb failed: ${message}` });
        return reply.code(502).send({ error: message });
      }
    }),
  );
}
