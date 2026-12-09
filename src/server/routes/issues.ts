import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { absentOr } from '../../schemaErrors.js';
import { goalPauseOrigin } from '../../goalPause.js';
import { issueConclusionOrigin } from '../../issueConclusion.js';
import { bugTicketFields } from '../../tickets/bugFiling.js';
import { trackerCoordinates } from '../../mcp/findings.js';
import { dedupeCandidates, renderCandidates } from '../../tickets/candidates.js';
import { MAX_INSTRUCTION, withdrawGoalInstruction, writeGoalInstruction } from '../../goalInstructions.js';
import { goalFingerprint } from '../../intake/appraisal.js';
import { ShortfallBody } from '../../delivery/shortfall.js';
import { overruleShortfall } from '../../delivery/overrule.js';
import { applyProfilePin } from '../../intake/profilePin.js';
import { settlePlacement } from '../../intake/placementSettle.js';
import { GateReleaseBody } from '../../environments/arrival.js';
import { validationHeadline } from '../../delivery/closeOut.js';
import { goalValidation } from '../../validation/goal.js';
import { clearGoalWork } from '../../runs/endRun.js';
import { applyIssueWatch, issueWatchContext } from '../../issueWatch.js';
import { issueOrigin } from '../../plans/planning.js';
import { INVESTIGATION_RESOLUTIONS } from '../../intake/investigationResolutions.js';
import { investigationStanding, investigationStandings } from '../../intake/investigation.js';
import { checked, IssueNumberParams, optionalText, requiredBoolean, requiredText } from '../validation.js';
import type { RouteContext } from './context.js';
import type { GoalAgentsPayload } from '../../wire.js';

// → docs/spec/16-http-api.md

export const MAX_BUG_SUMMARY = 4000;

export function register(app: FastifyInstance, ctx: RouteContext): void {
  registerWatchAndState(app, ctx);
  registerPlacement(app, ctx);
  registerSteering(app, ctx);
  registerSnooze(app, ctx);
  registerVerdicts(app, ctx);
  registerInvestigation(app, ctx);
  registerDeliveryOutcome(app, ctx);
  registerBugFiling(app, ctx);
  registerGoalAgents(app, ctx);
}

function registerWatchAndState(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, connector, harness, errors } = system;
  const WatchBody = z.object({ watched: requiredBoolean('watched must be a boolean') });
  app.post(
    '/api/issues/:number/watch',
    checked({ params: IssueNumberParams, body: WatchBody }, async ({ params, body, reply }) => {
      const { number: issueNumber } = params;
      const { watched } = body;
      const outcome = await applyIssueWatch(
        issueWatchContext(system),
        issueNumber,
        watched,
        `while ${watched ? 'watching' : 'dropping'} #${issueNumber}`,
      );
      const { targets, failed } = outcome;

      hub.broadcast({ type: 'world:changed' });
      if (targets.length > 0 && failed.length === targets.length) {
        return reply.code(400).send({ error: failed[0]?.message ?? 'no watch tag could be written' });
      }
      harness.startCycle('manual');
      if (failed.length > 0) {
        return reply.code(400).send({
          error:
            `Tagged ${targets.length - failed.length} of ${targets.length} items; ` +
            `#${failed.map((f) => f.number).join(', #')} kept the old tag: ${failed[0]?.message ?? ''}`,
        });
      }
      return { ok: true, watched, cascaded: Math.max(targets.length - 1, 0) };
    }),
  );

  const StateBody = z.object({
    state: requiredText('state must name a tracker state', {
      length: 80,
      message: 'state must be at most 80 characters',
    }),
  });
  app.post(
    '/api/issues/:number/state',
    checked({ params: IssueNumberParams, body: StateBody }, async ({ params, body, reply }) => {
      const { number } = params;
      const { state } = body;
      if (!connector.canSetWorkItemState()) {
        return reply
          .code(400)
          .send({ error: 'This tracker cannot write work item states, so nothing here can be moved.' });
      }

      try {
        const result = await connector.setWorkItemState({ number, state });
        if (!result.ok) {
          return reply.code(400).send({ error: `The tracker did not take "${state}" for #${number}.` });
        }
      } catch (err) {
        const message = (err as Error).message;
        errors.record({ source: 'server', message: `Failed to move #${number} to "${state}": ${message}` });
        return reply.code(400).send({ error: message });
      }

      store.world.patchWorldState({ number, state });
      store.tickets.patchTicketState({ number, state });
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, state };
    }),
  );
}

function registerPlacement(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, connector, harness, config, errors } = system;
  const ProfileBody = z.object({ profile: optionalText('profile') });
  app.post(
    '/api/issues/:number/profile',
    checked({ params: IssueNumberParams, body: ProfileBody }, async ({ params, body, reply }) => {
      const { number: issueNumber } = params;
      const outcome = await applyProfilePin(
        { store, sink: connector, errors, labelPrefix: config.labelPrefix, agentModels: config.agentModels },
        issueNumber,
        body.profile ?? null,
      );
      if (!outcome.ok) {
        if (outcome.wrote) hub.broadcast({ type: 'world:changed' });
        return reply.code(400).send({ error: outcome.error });
      }
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, profile: outcome.profile, answered: outcome.answered };
    }),
  );

  const PlacementBody = z.object({
    parent: z.number().int().positive().optional(),
  });
  app.post(
    '/api/issues/:number/parent',
    checked({ params: IssueNumberParams, body: PlacementBody }, async ({ params, body, reply }) => {
      const outcome = await settlePlacement({ store, connector, errors }, params.number, 'parent', async () => {
        if (body.parent === undefined) return;
        await connector.setWorkItemParent({ number: params.number, parentNumber: body.parent });
      });
      if (!outcome.ok) return reply.code(400).send({ error: outcome.error });
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, parent: body.parent ?? null, settled: outcome.settled };
    }),
  );

  const AreaPathBody = z.object({ areaPath: optionalText('areaPath') });
  app.post(
    '/api/issues/:number/area-path',
    checked({ params: IssueNumberParams, body: AreaPathBody }, async ({ params, body, reply }) => {
      const outcome = await settlePlacement({ store, connector, errors }, params.number, 'areaPath', async () => {
        if (body.areaPath === undefined) return;
        await connector.setWorkItemAreaPath({ number: params.number, areaPath: body.areaPath });
      });
      if (!outcome.ok) return reply.code(400).send({ error: outcome.error });
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, areaPath: body.areaPath ?? null, settled: outcome.settled };
    }),
  );
}

function registerSnooze(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, harness } = system;
  const SnoozeBody = z.object({
    snoozed: requiredBoolean('snoozed must be a boolean'),
    until: z.string({ error: 'until must be a date' }).nullable().optional(),
  });
  app.post(
    '/api/issues/:number/snooze',
    checked({ params: IssueNumberParams, body: SnoozeBody }, ({ params, body, reply }) => {
      const until = body.until ?? null;
      if (body.snoozed && until !== null && !(Date.parse(until) > Date.now())) {
        return reply.code(400).send({ error: 'until must be a date in the future' });
      }
      const at = until === null ? null : new Date(until).toISOString();
      store.pauses.setGoalPause(goalPauseOrigin(params.number), body.snoozed, body.snoozed ? at : null);
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, snoozed: body.snoozed, until: body.snoozed ? at : null };
    }),
  );
}

function registerSteering(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, harness } = system;
  const PriorityBody = z.object({ priority: requiredBoolean('priority must be a boolean') });
  app.post(
    '/api/issues/:number/priority',
    checked({ params: IssueNumberParams, body: PriorityBody }, async ({ params, body }) => {
      const { number: issueNumber } = params;
      const { priority } = body;
      store.priority.setGoalPriority(issueConclusionOrigin(issueNumber), priority);
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, priority };
    }),
  );

  const ConclusionBody = z.object({
    verdict: z.union([z.literal('done'), z.literal('more_work'), z.null()], {
      error: 'verdict must be "done", "more_work" or null',
    }),
    note: optionalText('note'),
  });
  app.post(
    '/api/issues/:number/conclusion',
    checked({ params: IssueNumberParams, body: ConclusionBody }, async ({ params, body }) => {
      const { number: issueNumber } = params;
      const { verdict, note } = body;
      const originRef = issueConclusionOrigin(issueNumber);
      if (verdict === null) {
        store.verdicts.clearIssueConclusion(originRef);
        hub.broadcast({ type: 'world:changed' });
        return { ok: true, verdict: null };
      }
      const conclusion = store.verdicts.recordIssueConclusion({
        originRef,
        verdict,
        note: note ?? 'Set by the operator from the cockpit.',
        by: 'operator',
      });
      hub.broadcast({ type: 'world:changed' });
      if (verdict === 'more_work') harness.startCycle('manual');
      return { ok: true, conclusion };
    }),
  );

  const InstructionBody = z.object({
    text: z
      .string(absentOr('text is required', 'text must be a string'))
      .trim()
      .min(1, 'text is required — say what you want done')
      .max(MAX_INSTRUCTION, `text is too long (max ${MAX_INSTRUCTION} characters)`),
  });
  app.post(
    '/api/issues/:number/instruction',
    checked({ params: IssueNumberParams, body: InstructionBody }, async ({ params, body }) => {
      const { instruction } = writeGoalInstruction(store, issueConclusionOrigin(params.number), body.text);
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, instruction };
    }),
  );

  const InstructionParams = IssueNumberParams.extend({ id: z.string() });
  app.delete(
    '/api/issues/:number/instruction/:id',
    checked({ params: InstructionParams }, async ({ params, reply }) => {
      const outcome = withdrawGoalInstruction(store, issueConclusionOrigin(params.number), params.id);
      if (!outcome.ok) return reply.code(409).send({ error: 'no standing instruction with that id' });
      hub.broadcast({ type: 'world:changed' });
      return { ok: true, standing: outcome.standing };
    }),
  );
}

function registerInvestigation(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, harness } = system;
  const InvestigationBody = z.union(
    [
      z.object({ resolution: z.enum(INVESTIGATION_RESOLUTIONS) }).strict(),
      z.object({ clear: z.literal(true) }).strict(),
    ],
    {
      error: `body must be { resolution: ${INVESTIGATION_RESOLUTIONS.map((r) => `"${r}"`).join(' | ')} } or { clear: true }`,
    },
  );
  app.post(
    '/api/issues/:number/investigation',
    checked({ params: IssueNumberParams, body: InvestigationBody }, async ({ params, body, reply }) => {
      const originRef = issueOrigin(params.number);
      if ('clear' in body) {
        store.investigations.clear(originRef);
        hub.broadcast({ type: 'world:changed' });
        harness.startCycle('manual');
        return { ok: true, investigation: null };
      }
      const recorded = store.investigations.get(originRef);
      if (recorded === null)
        return reply.code(404).send({ error: `no investigation is recorded for #${params.number}` });
      const tickets = store.world.getWorldBaseline()?.issues.filter((i) => i.number === params.number) ?? [];
      if (tickets.length === 0)
        return reply.code(409).send({
          error: `#${params.number} is not in the last world snapshot, so its findings hold nothing and cannot be resolved`,
        });
      const standing = investigationStanding(
        investigationStandings(tickets, [recorded], system.issuePickup),
        params.number,
      );
      if (standing.current === null)
        return reply.code(409).send({
          error: `the investigation recorded for #${params.number} is about an earlier text of the ticket; it is not current and cannot be resolved — clear it to investigate again`,
        });
      if (standing.inForce === null)
        return reply.code(409).send({
          error: `#${params.number} no longer carries the ${system.issuePickup.investigateLabel} label, so its findings hold nothing and cannot be resolved — put the label back to act on them`,
        });
      const investigation = store.investigations.resolve(originRef, body.resolution);
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, investigation };
    }),
  );
}

function registerVerdicts(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, harness } = system;
  const AppraisalBody = z.object({
    verdict: z.union([z.literal('workable'), z.literal('unclear'), z.null()], {
      error: 'verdict must be "workable", "unclear" or null',
    }),
    summary: optionalText('summary'),
  });
  app.post(
    '/api/issues/:number/appraisal',
    checked({ params: IssueNumberParams, body: AppraisalBody }, async ({ params, body, reply }) => {
      const { number: issueNumber } = params;
      const { verdict, summary } = body;
      const originRef = issueConclusionOrigin(issueNumber);
      if (verdict === null) {
        store.verdicts.clearAppraisal(originRef);
        hub.broadcast({ type: 'world:changed' });
        harness.startCycle('manual');
        return { ok: true, appraisal: null };
      }
      const issue = store.world.getWorldBaseline()?.issues.find((i) => i.number === issueNumber);
      if (!issue) return reply.code(404).send({ error: 'issue not in the last world snapshot' });
      const appraisal = store.verdicts.recordAppraisal({
        originRef,
        verdict,
        summary: summary ?? 'Set by the operator from the cockpit.',
        goalRef: goalFingerprint(issue.title, issue.body),
        by: 'operator',
      });
      hub.broadcast({ type: 'world:changed' });
      if (verdict === 'workable') harness.startCycle('manual');
      return { ok: true, appraisal };
    }),
  );

  const DeliveredBody = z.object({
    delivered: requiredBoolean('delivered must be a boolean'),
    summary: optionalText('summary'),
  });
  app.post(
    '/api/issues/:number/delivered',
    checked({ params: IssueNumberParams, body: DeliveredBody }, async ({ params, body }) => {
      const { number: issueNumber } = params;
      const { delivered, summary } = body;
      const originRef = issueConclusionOrigin(issueNumber);
      if (!delivered) {
        store.verdicts.clearDelivery(originRef);
        hub.broadcast({ type: 'world:changed' });
        harness.startCycle('manual');
        return { ok: true, delivered: false };
      }
      const delivery = store.verdicts.recordDelivery({
        originRef,
        summary: summary ?? 'Marked delivered by the operator.',
        by: 'operator',
      });
      hub.broadcast({ type: 'world:changed' });
      return { ok: true, delivery };
    }),
  );
}

function registerDeliveryOutcome(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, harness } = system;
  app.post(
    '/api/issues/:number/environment-gate',
    checked({ params: IssueNumberParams, body: GateReleaseBody }, async ({ params, body }) => {
      const goalRef = issueConclusionOrigin(params.number);
      if (!body.released) {
        store.environments.clearEnvironmentGateRelease(goalRef);
        hub.broadcast({ type: 'world:changed' });
        return { ok: true, released: null };
      }
      const release = store.environments.releaseEnvironmentGate(goalRef, body.note ?? '');
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, released: release };
    }),
  );

  app.post(
    '/api/issues/:number/shortfall',
    checked({ params: IssueNumberParams, body: ShortfallBody }, async ({ params, body }) => {
      const { number: issueNumber } = params;
      const originRef = issueConclusionOrigin(issueNumber);
      if (body.cause === null) {
        store.verdicts.clearShortfall(originRef);
        hub.broadcast({ type: 'world:changed' });
        harness.startCycle('manual');
        return { ok: true, shortfall: null };
      }
      const shortfall = store.verdicts.recordShortfall({
        originRef,
        cause: body.cause ?? null,
        partSlug: body.part ?? null,
        summary: body.summary ?? 'Marked as not delivered by the operator.',
        by: 'operator',
      });
      hub.broadcast({ type: 'world:changed' });
      return { ok: true, shortfall };
    }),
  );

  const OverruleBody = z.object({
    text: z
      .string(absentOr('text is required', 'text must be a string'))
      .trim()
      .min(1, 'text is required — say why the assessment is wrong')
      .max(MAX_INSTRUCTION, `text is too long (max ${MAX_INSTRUCTION} characters)`),
  });
  app.post(
    '/api/issues/:number/shortfall/overrule',
    checked({ params: IssueNumberParams, body: OverruleBody }, async ({ params, body, reply }) => {
      const outcome = overruleShortfall(store, issueConclusionOrigin(params.number), body.text);
      if (!outcome.ok) return reply.code(409).send({ error: outcome.error });
      const { delivery, instruction } = outcome;
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, delivery, instruction };
    }),
  );

  const DismissRunBody = z.object({ note: optionalText('note') });
  app.post(
    '/api/issues/:number/dismiss-run',
    checked({ params: IssueNumberParams, body: DismissRunBody }, async ({ params, body, reply }) => {
      const origin = issueConclusionOrigin(params.number);
      const validation = goalValidation(store, origin);
      if (validation && validation.verdict.state === 'flagged' && body.note === undefined)
        return reply.code(400).send({
          error: `note is required — ${validationHeadline(validation.verdict)} Say what you are doing about them, or waive them first.`,
        });
      const dismissed = store.runs.dismissIssueRun(origin, body.note ?? null);
      if (!dismissed) return reply.code(409).send({ error: 'no run to dismiss' });
      const cleared = clearGoalWork(store, system.agents, params.number);
      await applyIssueWatch(issueWatchContext(system), params.number, false, `while abandoning #${params.number}`);
      hub.broadcast({ type: 'dirty' });
      return { ok: true, cleared };
    }),
  );
}

function registerBugFiling(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, harness, config } = system;
  const RaiseBugBody = z.object({
    summary: z
      .string(absentOr('summary is required', 'summary must be a string'))
      .trim()
      .min(1, 'summary is required — say what is wrong')
      .max(MAX_BUG_SUMMARY, `summary is too long (max ${MAX_BUG_SUMMARY} characters)`),
    title: optionalText('title'),
  });
  app.post(
    '/api/issues/:number/bug',
    checked({ params: IssueNumberParams }, async ({ params, req, reply }) => {
      const { number: issueNumber } = params;
      const issue = store.world.getWorldBaseline()?.issues.find((i) => i.number === issueNumber);
      if (!issue) return reply.code(404).send({ error: 'issue not in the last world snapshot' });
      const tracker = trackerCoordinates(config);
      if (!tracker)
        return reply
          .code(409)
          .send({ error: 'no issue tracker is configured to file into (the issues provider is fake or unconfigured)' });

      return checked({ body: RaiseBugBody }, async ({ body }) => {
        const derived = bugTicketFields(issue, body.summary, tracker);
        const title = body.title ?? derived.title;
        const candidates = renderCandidates(dedupeCandidates(store.tickets.listTrackerItems(), body.summary));
        const prompt = [system.prompts.render('raise-bug', derived.vars), candidates]
          .filter((part) => part !== null)
          .join('\n\n');
        const job = store.jobs.createJob({ title, prompt, kind: 'desk' });
        const filing = store.bugFilings.createBugFiling({
          jobId: job.id,
          originRef: issueConclusionOrigin(issueNumber),
        });
        hub.broadcast({ type: 'world:changed' });
        harness.startCycle('manual');
        return { ok: true, filing, job };
      })(req, reply);
    }),
  );
}

function registerGoalAgents(app: FastifyInstance, { system }: RouteContext): void {
  const { store } = system;
  const GoalAgentsQuery = z.object({
    prs: z
      .string()
      .optional()
      .transform((raw, ctx) => {
        if (raw === undefined || raw.trim() === '') return [] as number[];
        const parts = raw.split(',').map((p) => p.trim());
        const numbers = parts.map(Number);
        if (numbers.some((n) => !Number.isInteger(n) || n <= 0)) {
          ctx.addIssue({ code: 'custom', message: 'prs must be a comma-separated list of PR numbers' });
          return z.NEVER;
        }
        return numbers;
      }),
  });
  app.get(
    '/api/issues/:number/agents',
    checked({ params: IssueNumberParams, query: GoalAgentsQuery }, async ({ params, query }) => {
      const ref = issueConclusionOrigin(params.number);
      const tasks = store.tasks.listGoalTasks(
        ref,
        query.prs.map((n) => `pr:${n}`),
      );
      return {
        ref,
        agents: store.agents.listAgentsForTasks(tasks.map((t) => t.id)),
        tasks,
      } satisfies GoalAgentsPayload;
    }),
  );
}
