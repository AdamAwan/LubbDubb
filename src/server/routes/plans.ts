import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { absentOr } from '../../schemaErrors.js';
import { orderedProfiles } from '../../agents/modelPolicy.js';
import { acceptanceCriteria, planIssueNumber } from '../../plans/parts.js';
import { partRestartRefusal, restartPlanPart } from '../../plans/partRestart.js';
import { latestPlanDiff, proposedPlanDiff } from '../../plans/planDiff.js';
import { amendPlanInPlace, amendmentNotes } from '../../plans/planAmendment.js';
import { freshReplanRefusal } from '../../plans/freshReplan.js';
import { replanPlan } from '../../plans/replan.js';
import { regroupedDocument } from '../../plans/regroup.js';
import { planNarrative, planPartInputs, validatePlanDocument, type PlanDocument } from '../../plans/planDocument.js';
import type { PendingPlanAmendment, PlanHistory } from '../../wire.js';
import type { FreshReplan, PlanAmendment, PlanNarrative, PlanPartInput, PlanPicture } from '../../types.js';
import type { ErrorRecorder } from '../../errorLog.js';
import type { Store } from '../../store/store.js';
import { AcceptanceBody, checked, IdParams, optionalText, requiredText } from '../validation.js';
import type { RouteContext } from './context.js';

// → docs/spec/http-api.md

const PartProfileBody = z.object({
  slug: requiredText('slug is required — the part being pinned'),
  profile: optionalText('profile'),
});

const RegroupBody = z.object({
  groups: z
    .array(
      z.object({
        slug: requiredText('every group needs the slug of the part it is'),
        atoms: z.array(z.string().min(1), { error: 'atoms must be a list of atom slugs' }).default([]),
        title: optionalText('title'),
        scope: optionalText('scope'),
      }),
      absentOr(
        'groups is required — one entry per part, saying which atoms it carries',
        'groups must be a list — one entry per part, saying which atoms it carries',
      ),
    )
    .min(1, 'a regrouped plan still needs at least one part'),
});

const ReplanBody = z.object({ fresh: z.boolean().optional(), why: optionalText('why') }).optional();

const RestartPartBody = z.object({ slug: requiredText('slug is required — the part being restarted') });

export function register(app: FastifyInstance, ctx: RouteContext): void {
  registerPlanRoutes(app, ctx);
  registerPartEdits(app, ctx);
  registerRegroup(app, ctx);
  registerRestartPart(app, ctx);
}

function registerPlanRoutes(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, harness, proposals } = system;

  app.get(
    '/api/plans/:id/history',
    checked({ params: IdParams }, async ({ params, reply }) => {
      const { id } = params;
      const plan = store.plans.getPlan(id);
      if (!plan) return reply.code(404).send({ error: 'plan not found' });
      const revisions = store.plans.listPlanRevisions(id);
      const pending = store.plans.listPlanAmendments(id).find((a) => a.status === 'pending') ?? null;
      return {
        revisions,
        diff: latestPlanDiff(revisions),
        pending: pendingView(pending, store, system.errors),
      } satisfies PlanHistory;
    }),
  );

  app.get(
    '/api/plans/:id/picture',
    checked({ params: IdParams }, async ({ params, reply }) => {
      const picture = store.plans.getPlanPicture(params.id);
      if (!picture) return reply.code(404).send({ error: 'this plan has no picture' });
      return picture satisfies PlanPicture;
    }),
  );

  app.post(
    '/api/plans/:id/replan',
    checked({ params: IdParams, body: ReplanBody }, async ({ params, body, reply }) => {
      const { id } = params;
      const plan = store.plans.getPlan(id);
      if (!plan) return reply.code(404).send({ error: 'plan not found' });
      let fresh: Omit<FreshReplan, 'pending'> | undefined;
      if (body?.fresh === true) {
        const refused = freshReplanRefusal(plan, store.plans.listPlanParts(plan.id));
        if (refused !== null) return reply.code(409).send({ error: `Not replanned from scratch: ${refused}.` });
        const why = body.why ?? 'no reason was given';
        fresh = { by: 'operator', why, at: new Date().toISOString() };
      }
      const next = replanPlan({ store, proposals }, plan, fresh);
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, plan: next };
    }),
  );
}

function registerPartEdits(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, harness, config } = system;

  app.post(
    '/api/plans/:id/acceptance',
    checked({ params: IdParams, body: AcceptanceBody }, async ({ params, body, reply }) => {
      const plan = store.plans.getPlan(params.id);
      if (!plan) return reply.code(404).send({ error: 'plan not found' });
      const part = store.plans.listPlanParts(plan.id).find((p) => p.slug === body.slug);
      if (!part) return reply.code(404).send({ error: `plan ${params.id} has no part "${body.slug}"` });
      const criteria = acceptanceCriteria(part);
      if (!criteria.some((c) => c.text === body.criterion))
        return reply.code(409).send({ error: 'that criterion is not one this part declares' });
      const next = body.met
        ? [...part.acceptanceMet.filter((c) => c !== body.criterion), body.criterion]
        : part.acceptanceMet.filter((c) => c !== body.criterion);
      const updated = store.plans.setPartAcceptanceMet(part.id, next);
      hub.broadcast({ type: 'world:changed' });
      return { ok: true, part: updated };
    }),
  );

  app.post(
    '/api/plans/:id/part-profile',
    checked({ params: IdParams, body: PartProfileBody }, async ({ params, body, reply }) => {
      const plan = store.plans.getPlan(params.id);
      if (!plan) return reply.code(404).send({ error: 'plan not found' });
      const part = store.plans.listPlanParts(plan.id).find((p) => p.slug === body.slug);
      if (!part) return reply.code(404).send({ error: `plan ${params.id} has no part "${body.slug}"` });
      const wanted = body.profile ?? null;
      const known = orderedProfiles(config.agentModels).map((p) => p.name);
      if (wanted !== null && !known.includes(wanted))
        return reply.code(400).send({
          error:
            known.length === 0
              ? 'This deployment configures no agentModels.profiles, so there is nothing to pick.'
              : `"${wanted}" is not one of this deployment's profiles: ${known.join(', ')}.`,
        });
      const updated = store.plans.setPartProfile(part.id, wanted);
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, part: updated };
    }),
  );
}

function registerRegroup(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, harness, proposals } = system;

  app.post(
    '/api/plans/:id/regroup',
    checked({ params: IdParams, body: RegroupBody }, async ({ params, body, reply }) => {
      const plan = store.plans.getPlan(params.id);
      if (!plan) return reply.code(404).send({ error: 'plan not found' });
      const regrouped = regroupedDocument({
        plan,
        parts: store.plans.listPlanParts(plan.id),
        atoms: store.plans.listPlanAtoms(plan.id),
        groups: body.groups,
      });
      if (!regrouped.ok) return reply.code(400).send({ error: regrouped.error });

      const result = amendPlanInPlace(
        { store, proposals },
        plan,
        regrouped.document,
        'superseded by a regroup in the cockpit',
      );
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return {
        ok: true,
        detail:
          `The plan for ${plan.originRef} is regrouped into ${regrouped.document.parts.length} part(s) and is ` +
          'waiting on your approval. Nothing is scheduled until you give it.',
        retired: result.retired,
      };
    }),
  );
}

function registerRestartPart(app: FastifyInstance, { system, hub }: RouteContext): void {
  const { store, harness } = system;

  app.post(
    '/api/plans/:id/restart-part',
    checked({ params: IdParams, body: RestartPartBody }, async ({ params, body, reply }) => {
      const plan = store.plans.getPlan(params.id);
      if (!plan) return reply.code(404).send({ error: 'plan not found' });
      const part = store.plans.listPlanParts(plan.id).find((p) => p.slug === body.slug);
      if (!part) return reply.code(404).send({ error: `plan ${params.id} has no part "${body.slug}"` });
      const issueNumber = planIssueNumber(plan.originRef);
      if (issueNumber === null)
        return reply.code(400).send({ error: `${plan.originRef} names no issue, so its parts have no branch to drop` });
      const refusal = partRestartRefusal(part, store.tasks.listOutstandingTasks(), system.connector.canClosePr());
      if (refusal !== null) return reply.code(400).send({ error: refusal });

      const done = await restartPlanPart(
        { store, sink: system.connector, worktrees: system.worktrees, errors: system.errors },
        part,
        issueNumber,
      );
      if (!done.ok) return reply.code(400).send({ error: done.error });
      hub.broadcast({ type: 'world:changed' });
      harness.startCycle('manual');
      return { ok: true, part: done.part, detail: done.detail };
    }),
  );
}

function pendingView(
  amendment: PlanAmendment | null,
  store: Store,
  errors: ErrorRecorder,
): PendingPlanAmendment | null {
  if (!amendment) return null;
  const declared = readDeclaration(amendment, errors);
  return {
    id: amendment.id,
    note: amendment.note,
    author: amendment.author,
    createdAt: amendment.createdAt,
    diff:
      declared === null
        ? null
        : proposedPlanDiff(store.plans.listPlanRevisions(amendment.planId), {
            narrative: declared.narrative,
            parts: declared.parts,
          }),
    warnings: declared === null ? [] : amendmentNotes(store, amendment.planId, declared.document),
  };
}

function readDeclaration(
  amendment: PlanAmendment,
  errors: ErrorRecorder,
): { document: PlanDocument; narrative: PlanNarrative; parts: PlanPartInput[] } | null {
  try {
    const parsed = validatePlanDocument(JSON.parse(amendment.document) as unknown);
    if (!parsed.ok) {
      errors.record({
        source: 'server',
        message: `The pending amendment ${amendment.id} no longer validates, so the plan sheet draws no diff for it: ${parsed.error}`,
      });
      return null;
    }
    return {
      document: parsed.document,
      narrative: planNarrative(parsed.document),
      parts: planPartInputs(parsed.document),
    };
  } catch (err) {
    errors.record({
      source: 'server',
      message: `The pending amendment ${amendment.id} could not be read, so the plan sheet draws no diff for it`,
      detail: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}
