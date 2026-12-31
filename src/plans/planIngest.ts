import type { Store } from '../store/store.js';
import type { Plan, PlanStatus } from '../types.js';
import type { PlanDocument } from './planDocument.js';
import { planAtomInputs, planNarrative, planPartInputs } from './planDocument.js';
import { declaresCheckSet, validationCheckInputs, validationResourceInputs } from '../validation/checkDocument.js';
import { watchCheckInputs } from '../validation/watchDocument.js';
import { stateQueryInputs } from '../validation/stateDocument.js';
import { withdrawResourceAsks } from '../validation/ask.js';
import { cardAfter } from './planCard.js';
import { planProposalRef } from '../proposals/proposals.js';
import { watchHintOf } from './watchHint.js';
import { partIsHuman, partOrigin, partsToRetire, planIssueNumber } from './parts.js';
import { AMENDED_PART_RESOLUTION, withdrawPartAsks } from './partAsks.js';

// → docs/spec/planning.md

const SUPERSEDED_CHECK_REASON = 'An amended plan no longer includes this check.';

const AMENDED_CHECK_NOTE = 'A replan changed this check. Re-read it before you rely on the result you had.';

interface PlanIngestResult {
  plan: Plan;
  status: PlanStatus;
  retired: string[];
}

export function ingestPlanDocument(
  store: Store,
  input: {
    doc: PlanDocument;
    originRef: string;
    title: string;
    approved?: boolean;
    /** The document is a planner's, so its card is the whole of the plan's rather than a change to it. */
    wholeCard?: boolean;
  },
): PlanIngestResult {
  const { doc, originRef, title } = input;
  const existingPlan = store.plans.getPlanByOrigin(originRef);
  const existing = existingPlan ? store.plans.listPlanParts(existingPlan.id) : [];
  const declared = planPartInputs(doc);
  const retire = partsToRetire(
    existing,
    declared.map((p) => p.slug),
  );
  const status: PlanStatus = input.approved === true ? 'active' : 'awaiting_approval';

  const narrative = planNarrative(doc);
  const upserted = store.plans.upsertPlan({ originRef, title, status, ...narrative });
  const hint = watchHintOf(doc.watchHint);
  if (hint) store.plans.setPlanWatchHint(upserted.id, hint);
  store.plans.setPlanInterfaces(upserted.id, { interfaces: doc.interfaces, prototype: doc.prototype });
  recordCard(store, upserted, doc, input.wholeCard === true);
  if (input.approved !== true) withdrawStaleAsk(store, originRef);
  const plan = recordConflicts(store, upserted, doc, status);
  settleFreshReplan(store, existingPlan);
  store.plans.recordPlanRevision(plan.id, { narrative, parts: declared });
  for (const part of retire) store.plans.updatePlanPart(part.id, { status: 'retired' });
  withdrawPartAsks(store, retire, AMENDED_PART_RESOLUTION);
  store.plans.upsertPlanAtoms(plan.id, planAtomInputs(doc));
  const written = store.plans.upsertPlanParts(plan.id, declared);
  const issueNumber = planIssueNumber(originRef);
  for (const part of written.filter(partIsHuman)) {
    store.humanTasks.recordHumanTask({
      title: part.title,
      detail: part.acceptance ?? part.scope,
      originRef: issueNumber === null ? null : partOrigin(issueNumber, part.slug),
      partId: part.id,
      agentId: null,
      taskId: null,
    });
  }

  ingestPlanValidation(store, originRef, doc, written);

  if (doc.watch) store.watches.ingestGoalWatch(originRef, watchCheckInputs(doc.watch));

  if (doc.state) store.remoteValidation.saveStateQueries(originRef, stateQueryInputs(doc.state), 'plan');

  const rolled = input.approved === true ? store.plans.rollUpPlanStatus(plan.id) : null;

  return { plan: rolled ?? plan, status: rolled?.status ?? status, retired: retire.map((p) => p.slug) };
}

function recordCard(store: Store, plan: Plan, doc: PlanDocument, whole: boolean): void {
  const card = cardAfter(doc, plan.card ?? null, whole);
  if (card === null) return;
  store.plans.setPlanCard(plan.id, card, doc.picture ?? null);
}

/** An ask carries the questions of the plan it was raised for, so a document written over that plan takes it down. */
function withdrawStaleAsk(store: Store, originRef: string): void {
  const pending = store.escalations.pendingProposalFor('plan', planProposalRef(originRef));
  if (pending === null) return;
  const why = 'The plan was written again before it was answered, so it is asked about again.';
  store.escalations.withdrawProposal(pending.id, why);
  if (pending.escalationId !== null) store.escalations.answerEscalation(pending.escalationId, why);
}

function settleFreshReplan(store: Store, plan: Plan | null): void {
  if (plan?.freshReplan?.pending) store.plans.setFreshReplan(plan.id, { ...plan.freshReplan, pending: false });
}

function ingestPlanValidation(
  store: Store,
  originRef: string,
  doc: PlanDocument,
  written: readonly { slug: string }[],
): void {
  if (doc.validation) store.validation.recordValidationHint(originRef, doc.validation.hint ?? null);

  // A `validation` block that declares only a hint writes no check set. Reading a hint-only block as
  // `checks: []` would supersede a check set an operator may be halfway through — the omission rule
  // the whole-set transport is held to. → docs/spec/validation.md#amendment
  if (doc.validation && declaresCheckSet(doc.validation)) {
    const resources = validationResourceInputs(doc.validation.resources ?? []);
    withdrawResourceAsks(
      store,
      originRef,
      resources.filter((r) => !r.provided).map((r) => r.name),
    );
    store.validation.ingestValidation(originRef, {
      checks: validationCheckInputs(
        doc.validation,
        written.map((p) => p.slug),
      ),
      resources,
      supersededReason: SUPERSEDED_CHECK_REASON,
      amendNote: AMENDED_CHECK_NOTE,
    });
  }
}

/** The conflicts the plan declared, and a review due where the plan awaits approval under a feature supervisor. */
function recordConflicts(store: Store, plan: Plan, doc: PlanDocument, status: PlanStatus): Plan {
  store.plans.setPlanConflicts(plan.id, doc.conflicts ?? null);
  const goal = planIssueNumber(plan.originRef);
  if (status === 'awaiting_approval' && goal !== null && underFeature(store, goal))
    store.plans.setFeatureReview(plan.id, 'review', { status: 'due', feature: null, note: null });
  return store.plans.getPlan(plan.id) ?? plan;
}

/** Whether the goal is placed under a feature whose supervisor has not retired; the desk checks the rest. */
function underFeature(store: Store, goal: number): boolean {
  const feature = store.features.featureOf(goal)?.feature ?? null;
  if (feature === null) return false;
  const row = store.supervisor.get(feature);
  return row !== null && row.status !== 'retired';
}
