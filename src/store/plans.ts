import type Database from 'better-sqlite3';
import { nanoid } from 'nanoid';
import { liveParts, partSettled } from '../plans/parts.js';
import type {
  PartOutcomeKind,
  PlanAtom,
  PlanAtomInput,
  Plan,
  PlanEvidence,
  PlanInterface,
  PlanAmendment,
  PlanAmendmentAuthor,
  PlanAmendmentStatus,
  PlanCard,
  PlanCaveatAnswer,
  PlanNarrative,
  PlanPart,
  PlanPartInput,
  PlanPicture,
  PlanRevision,
  PlanStatus,
  FeatureReviewStatus,
  FeatureSentBack,
  FreshReplan,
  WatchHint,
} from '../types.js';
import { labelsById, type StoreContext } from './context.js';
import type { RowList } from './rowList.js';
import {
  planList,
  planPartList,
  rowToAmendment,
  rowToCaveatAnswer,
  carriedOver,
  rowToPlan,
  rowToPlanAtom,
  rowToPlanPart,
  rowToRevision,
  type PlanAmendmentRow,
  type PlanAtomRow,
  type PlanCaveatAnswerRow,
  type PlanPartRow,
  type PlanRevisionRow,
  type PlanRow,
} from './rows/plans.js';
import { storedPicture } from '../plans/planCard.js';
import { keptProse, redeclaredPart } from '../plans/redeclare.js';
import type { TextFiles } from './textFiles.js';

// → docs/spec/store.md

export { PLAN_COLUMNS } from './schema/plans.js';

export class PlanStore {
  private readonly plans: RowList<Plan>;
  private readonly parts: RowList<PlanPart>;
  constructor(
    private readonly ctx: StoreContext,
    private readonly prototypes: TextFiles,
    private readonly pictures: TextFiles,
  ) {
    this.plans = planList(ctx);
    this.parts = planPartList(ctx);
  }

  upsertPlan(input: {
    originRef: string;
    title: string;
    status: PlanStatus;
    diagnosis?: string | null;
    approach?: string | null;
    reason?: string | null;
    risks?: string | null;
    outOfScope?: string | null;
    alternatives?: string | null;
    openQuestions?: string | null;
    verification?: string | null;
    evidence?: PlanEvidence[] | null;
    document?: string | null;
    statusCommentRef?: string | null;
  }): Plan {
    const existing = this.getPlanByOrigin(input.originRef);
    const ts = this.ctx.now();
    const kept = keptProse(input, existing);
    const plan: Plan = {
      id: existing?.id ?? `plan_${nanoid(10)}`,
      originRef: input.originRef,
      title: input.title,
      status: input.status,
      reason: input.reason ?? null,
      diagnosis: kept.diagnosis,
      approach: kept.approach,
      risks: kept.risks,
      outOfScope: kept.outOfScope,
      alternatives: kept.alternatives,
      openQuestions: kept.openQuestions,
      verification: kept.verification,
      evidence: input.evidence ?? existing?.evidence ?? [],
      document: kept.document,
      ...carriedOver(existing),
      statusCommentRef: kept.statusCommentRef,
      createdAt: existing?.createdAt ?? ts,
      updatedAt: ts,
    };
    this.ctx
      .prep(
        `INSERT INTO plans (id, origin_ref, title, status, diagnosis, approach, reason, risks, out_of_scope,
           alternatives, open_questions, verification, evidence, document, status_comment_ref,
           created_at, updated_at)
         VALUES (@id, @originRef, @title, @status, @diagnosis, @approach, @reason, @risks, @outOfScope,
           @alternatives, @openQuestions, @verification, @evidence, @document, @statusCommentRef,
           @createdAt, @updatedAt)
         ON CONFLICT(origin_ref) DO UPDATE SET title=excluded.title, status=excluded.status,
           diagnosis=excluded.diagnosis, approach=excluded.approach,
           reason=excluded.reason, risks=excluded.risks, out_of_scope=excluded.out_of_scope,
           alternatives=excluded.alternatives, open_questions=excluded.open_questions,
           verification=excluded.verification, evidence=excluded.evidence,
           document=excluded.document, status_comment_ref=excluded.status_comment_ref, updated_at=excluded.updated_at`,
      )
      .run({ ...plan, evidence: JSON.stringify(plan.evidence) });
    this.plans.changed(plan.id);
    return plan;
  }

  recordPlanRevision(planId: string, input: { narrative: PlanNarrative; parts: PlanPartInput[] }): PlanRevision {
    const at = this.ctx.now();
    const row = this.ctx.prep(`SELECT MAX(seq) AS seq FROM plan_revisions WHERE plan_id=?`).get(planId) as
      { seq: number | null } | undefined;
    const revision: PlanRevision = {
      id: `rev_${nanoid(10)}`,
      planId,
      seq: (row?.seq ?? 0) + 1,
      narrative: input.narrative,
      parts: input.parts,
      at,
    };
    this.ctx
      .prep(
        `INSERT INTO plan_revisions (id, plan_id, seq, verdict, narrative, parts, at)
         VALUES (@id, @planId, @seq, @verdict, @narrative, @parts, @at)`,
      )
      .run({
        ...revision,
        verdict: 'parts',
        narrative: JSON.stringify(revision.narrative),
        parts: JSON.stringify(revision.parts),
      });
    return revision;
  }

  listPlanRevisions(planId: string): PlanRevision[] {
    const sql = `SELECT * FROM plan_revisions WHERE plan_id=? ORDER BY seq ASC`;
    return (this.ctx.prep(sql).all(planId) as PlanRevisionRow[]).map(rowToRevision);
  }

  recordPlanCaveatAnswers(
    planId: string,
    answers: readonly { caveatId: string; label: string; answer: string }[],
  ): PlanCaveatAnswer[] {
    const at = this.ctx.now();
    const written = answers.map((a) => ({ id: `pca_${nanoid(10)}`, planId, ...a, at }));
    const insert = this.ctx.prep(
      `INSERT INTO plan_caveat_answers (id, plan_id, caveat_id, label, answer, at)
       VALUES (@id, @planId, @caveatId, @label, @answer, @at)`,
    );
    for (const row of written) insert.run(row);
    return written;
  }

  listPlanCaveatAnswers(planId: string): PlanCaveatAnswer[] {
    const sql = `SELECT * FROM plan_caveat_answers WHERE plan_id=? ORDER BY at ASC, id ASC`;
    return (this.ctx.prep(sql).all(planId) as PlanCaveatAnswerRow[]).map(rowToCaveatAnswer);
  }

  listAllPlanCaveatAnswers(): PlanCaveatAnswer[] {
    const sql = `SELECT * FROM plan_caveat_answers ORDER BY at ASC, id ASC`;
    return (this.ctx.prep(sql).all() as PlanCaveatAnswerRow[]).map(rowToCaveatAnswer);
  }

  /** Every plan's answers on its `watch` caveat, which reach the watch author with the hint. */
  listWatchCaveatAnswers(): PlanCaveatAnswer[] {
    const sql = `SELECT * FROM plan_caveat_answers WHERE caveat_id='watch' ORDER BY at ASC, id ASC`;
    return (this.ctx.prep(sql).all() as PlanCaveatAnswerRow[]).map(rowToCaveatAnswer);
  }

  recordPlanAmendment(input: {
    planId: string;
    originRef: string;
    document: string;
    note: string;
    author: PlanAmendmentAuthor;
    authorRef: string | null;
  }): PlanAmendment {
    const at = this.ctx.now();
    const amendment: PlanAmendment = {
      id: `amd_${nanoid(10)}`,
      ...input,
      status: 'pending',
      resolution: null,
      createdAt: at,
      decidedAt: null,
    };
    this.ctx
      .prep(
        `INSERT INTO plan_amendments (id, plan_id, origin_ref, document, note, author, author_ref, status,
           resolution, created_at, decided_at)
         VALUES (@id, @planId, @originRef, @document, @note, @author, @authorRef, @status, @resolution,
           @createdAt, @decidedAt)`,
      )
      .run(amendment);
    return amendment;
  }

  getPlanAmendment(id: string): PlanAmendment | null {
    const row = this.ctx.prep(`SELECT * FROM plan_amendments WHERE id=?`).get(id) as PlanAmendmentRow | undefined;
    return row ? rowToAmendment(row) : null;
  }

  listPlanAmendments(planId: string): PlanAmendment[] {
    const sql = `SELECT * FROM plan_amendments WHERE plan_id=? ORDER BY created_at DESC`;
    return (this.ctx.prep(sql).all(planId) as PlanAmendmentRow[]).map(rowToAmendment);
  }

  listAllPlanAmendments(): PlanAmendment[] {
    const sql = `SELECT * FROM plan_amendments ORDER BY plan_id ASC, created_at DESC`;
    return (this.ctx.prep(sql).all() as PlanAmendmentRow[]).map(rowToAmendment);
  }

  listPendingPlanAmendments(): PlanAmendment[] {
    const sql = `SELECT * FROM plan_amendments WHERE status='pending' ORDER BY created_at ASC`;
    return (this.ctx.prep(sql).all() as PlanAmendmentRow[]).map(rowToAmendment);
  }

  settlePlanAmendment(
    id: string,
    status: Exclude<PlanAmendmentStatus, 'pending'>,
    resolution: string,
  ): PlanAmendment | null {
    const row = this.ctx.prep(`SELECT * FROM plan_amendments WHERE id=?`).get(id) as PlanAmendmentRow | undefined;
    if (!row || row.status !== 'pending') return null;
    const at = this.ctx.now();
    this.ctx
      .prep(`UPDATE plan_amendments SET status=?, resolution=?, decided_at=? WHERE id=? AND status='pending'`)
      .run(status, resolution, at, id);
    return { ...rowToAmendment(row), status, resolution, decidedAt: at };
  }

  getPlan(id: string): Plan | null {
    const row = this.ctx.prep(`SELECT * FROM plans WHERE id=?`).get(id) as PlanRow | undefined;
    return row ? rowToPlan(row) : null;
  }

  planLabels(ids: string[]): Map<string, string> {
    return labelsById(this.ctx, 'plans', ids);
  }

  getPlanByOrigin(originRef: string): Plan | null {
    const row = this.ctx.prep(`SELECT * FROM plans WHERE origin_ref=?`).get(originRef) as PlanRow | undefined;
    return row ? rowToPlan(row) : null;
  }

  listPlans(): Plan[] {
    return this.plans.list();
  }

  upsertPlanParts(planId: string, parts: PlanPartInput[]): PlanPart[] {
    const ts = this.ctx.now();
    const existing = new Map(this.listPlanParts(planId).map((p) => [p.slug, p]));
    const rows = parts.map((input) => redeclaredPart(planId, input, existing.get(input.slug), ts));
    const stmt = this.ctx.prep(
      `INSERT INTO plan_parts (id, plan_id, slug, seq, title, scope, touches, atoms, rationale, acceptance,
         acceptance_met, size, expected_kind, profile, coverage, visible, flag, change, change_note,
         outcome_kind, outcome_ref, outcome_summary, depends_on, branch, pr_number, status, blocked_reason,
         blocked_by, task_id, created_at, updated_at)
       VALUES (@id, @planId, @slug, @seq, @title, @scope, @touches, @atoms, @rationale, @acceptance,
         @acceptanceMet, @size, @expectedKind, @profile, @coverage, @visible, @flag, @change, @changeNote,
         @outcomeKind, @outcomeRef, @outcomeSummary, @dependsOn, @branch, @prNumber, @status, @blockedReason,
         @blockedBy, @taskId, @createdAt, @updatedAt)
       ON CONFLICT(plan_id, slug) DO UPDATE SET seq=excluded.seq, title=excluded.title, scope=excluded.scope,
         touches=excluded.touches, atoms=excluded.atoms, rationale=excluded.rationale, acceptance=excluded.acceptance,
         size=excluded.size, expected_kind=excluded.expected_kind, profile=excluded.profile,
         coverage=excluded.coverage, visible=excluded.visible, flag=excluded.flag,
         change=excluded.change, change_note=excluded.change_note,
         depends_on=excluded.depends_on, status=excluded.status,
         blocked_reason=excluded.blocked_reason, blocked_by=excluded.blocked_by,
         updated_at=excluded.updated_at`,
    );
    const insertAll = this.ctx.db.transaction((all: PlanPart[]) => {
      for (const p of all)
        stmt.run({
          ...p,
          dependsOn: JSON.stringify(p.dependsOn),
          touches: JSON.stringify(p.touches),
          atoms: p.atoms === undefined ? null : JSON.stringify(p.atoms),
          acceptanceMet: JSON.stringify(p.acceptanceMet),
        });
    });
    insertAll(rows);
    for (const p of rows) this.parts.changed(p.id);
    return rows;
  }

  listPlanParts(planId: string): PlanPart[] {
    const sql = `SELECT * FROM plan_parts WHERE plan_id=? ORDER BY seq ASC, slug ASC`;
    return (this.ctx.prep(sql).all(planId) as PlanPartRow[]).map(rowToPlanPart);
  }

  upsertPlanAtoms(planId: string, atoms: PlanAtomInput[]): PlanAtom[] {
    const ts = this.ctx.now();
    const rows: PlanAtom[] = atoms.map((atom) => ({ id: `${planId}:${atom.slug}`, planId, ...atom }));
    const stmt = this.ctx.prep(
      `INSERT INTO plan_atoms (id, plan_id, slug, seq, title, intent, touches, acceptance, depends_on, rejected,
         created_at, updated_at)
       VALUES (@id, @planId, @slug, @seq, @title, @intent, @touches, @acceptance, @dependsOn, @rejected, @at, @at)
       ON CONFLICT(plan_id, slug) DO UPDATE SET seq=excluded.seq, title=excluded.title, intent=excluded.intent,
         touches=excluded.touches, acceptance=excluded.acceptance, depends_on=excluded.depends_on,
         rejected=excluded.rejected, updated_at=excluded.updated_at`,
    );
    const write = this.ctx.db.transaction((all: PlanAtom[]) => {
      this.ctx
        .prep(`DELETE FROM plan_atoms WHERE plan_id=? AND slug NOT IN (SELECT value FROM json_each(?))`)
        .run(planId, JSON.stringify(all.map((a) => a.slug)));
      for (const atom of all)
        stmt.run({
          ...atom,
          touches: JSON.stringify(atom.touches),
          dependsOn: JSON.stringify(atom.dependsOn),
          rejected: JSON.stringify(atom.rejected),
          at: ts,
        });
    });
    write(rows);
    return rows;
  }

  listPlanAtoms(planId: string): PlanAtom[] {
    const sql = `SELECT * FROM plan_atoms WHERE plan_id=? ORDER BY seq ASC`;
    return (this.ctx.prep(sql).all(planId) as PlanAtomRow[]).map(rowToPlanAtom);
  }

  listAllPlanAtoms(): PlanAtom[] {
    const rows = this.ctx.prep(`SELECT * FROM plan_atoms ORDER BY plan_id ASC, seq ASC`).all() as PlanAtomRow[];
    return rows.map(rowToPlanAtom);
  }

  listAllPlanParts(): PlanPart[] {
    return this.parts.list();
  }

  updatePlanPart(
    id: string,
    patch: {
      status?: PlanPart['status'];
      branch?: string | null;
      prNumber?: number | null;
      taskId?: string | null;
      blockedReason?: string | null;
    },
  ): PlanPart | null {
    const row = this.ctx.prep(`SELECT * FROM plan_parts WHERE id=?`).get(id) as PlanPartRow | undefined;
    if (!row) return null;
    const next: PlanPart = {
      ...rowToPlanPart(row),
      ...patch,
      updatedAt: this.ctx.now(),
    };
    this.ctx
      .prep(
        `UPDATE plan_parts SET status=@status, branch=@branch, pr_number=@prNumber, task_id=@taskId,
           blocked_reason=@blockedReason, blocked_by=@blockedBy, updated_at=@updatedAt WHERE id=@id`,
      )
      .run({
        id: next.id,
        status: next.status,
        branch: next.branch,
        prNumber: next.prNumber,
        taskId: next.taskId,
        blockedReason: next.blockedReason,
        blockedBy: next.blockedBy,
        updatedAt: next.updatedAt,
      });
    this.parts.changed(id);
    return next;
  }

  setPartAcceptanceMet(id: string, criteria: string[]): PlanPart | null {
    const row = this.ctx.prep(`SELECT * FROM plan_parts WHERE id=?`).get(id) as PlanPartRow | undefined;
    if (!row) return null;
    const updatedAt = this.ctx.now();
    this.ctx
      .prep(`UPDATE plan_parts SET acceptance_met=?, updated_at=? WHERE id=?`)
      .run(JSON.stringify(criteria), updatedAt, id);
    this.parts.changed(id);
    return { ...rowToPlanPart(row), acceptanceMet: criteria, updatedAt };
  }

  setPartProfile(id: string, profile: string | null): PlanPart | null {
    const row = this.ctx.prep(`SELECT * FROM plan_parts WHERE id=?`).get(id) as PlanPartRow | undefined;
    if (!row) return null;
    const updatedAt = this.ctx.now();
    this.ctx.prep(`UPDATE plan_parts SET profile=?, updated_at=? WHERE id=?`).run(profile, updatedAt, id);
    this.parts.changed(id);
    return { ...rowToPlanPart(row), profile, updatedAt };
  }

  markPartDispatched(id: string, taskId: string, branch: string): PlanPart | null {
    return this.updatePlanPart(id, { status: 'dispatched', taskId, branch });
  }

  concludePlanPart(
    id: string,
    outcome: { kind: PartOutcomeKind; ref: string | null; summary: string },
  ): PlanPart | null {
    const result = this.ctx
      .prep(
        `UPDATE plan_parts SET status='concluded', outcome_kind=?, outcome_ref=?, outcome_summary=?, updated_at=?
         WHERE id=? AND status IN ('dispatched','in_review')`,
      )
      .run(outcome.kind, outcome.ref, outcome.summary, this.ctx.now(), id);
    this.parts.changed(id);
    if (result.changes === 0) return null;
    const row = this.ctx.prep(`SELECT * FROM plan_parts WHERE id=?`).get(id) as PlanPartRow | undefined;
    return row ? rowToPlanPart(row) : null;
  }

  concludeHumanPart(id: string, summary: string): PlanPart | null {
    const result = this.ctx
      .prep(
        `UPDATE plan_parts SET status='concluded', outcome_kind='human', outcome_summary=?, blocked_reason=NULL,
           blocked_by=NULL, updated_at=? WHERE id=? AND status IN ('pending','ready','blocked')`,
      )
      .run(summary, this.ctx.now(), id);
    this.parts.changed(id);
    if (result.changes === 0) return null;
    const row = this.ctx.prep(`SELECT * FROM plan_parts WHERE id=?`).get(id) as PlanPartRow | undefined;
    return row ? rowToPlanPart(row) : null;
  }

  setPlanStatus(id: string, status: PlanStatus, reason?: string): Plan | null {
    const row = this.ctx.prep(`SELECT * FROM plans WHERE id=?`).get(id) as PlanRow | undefined;
    if (!row) return null;
    const updatedAt = this.ctx.now();
    const next = reason ?? row.reason;
    this.ctx
      .prep(
        `UPDATE plans SET status=?, reason=?, updated_at=?,
           fresh_replan=json_set(fresh_replan, '$.pending', json('false')),
           feature_sent_back=CASE WHEN ? = 'planning' THEN NULL ELSE feature_sent_back END WHERE id=?`,
      )
      .run(status, next, updatedAt, status, id);
    this.plans.changed(id);
    return this.getPlan(id);
  }

  setPlanWatchHint(id: string, hint: WatchHint): void {
    this.ctx.prep(`UPDATE plans SET watch_hint=? WHERE id=?`).run(JSON.stringify(hint), id);
    this.plans.changed(id);
  }

  /** Each is left as it stands when absent; the prototype is a text file, so it never rides on `Plan`. */
  setPlanInterfaces(id: string, input: { interfaces?: PlanInterface[]; prototype?: string }): void {
    if (input.interfaces)
      this.ctx.prep(`UPDATE plans SET interfaces=? WHERE id=?`).run(JSON.stringify(input.interfaces), id);
    if (input.prototype !== undefined) this.prototypes.write(id, input.prototype);
  }

  getPlanPrototype(id: string): string | null {
    return this.prototypes.read(id);
  }

  prototypedPlanIds(): Set<string> {
    return new Set(this.prototypes.ids());
  }

  /** The picture is a text file beside the row, for the prototype's reason. */
  setPlanCard(id: string, card: PlanCard, picture: PlanPicture | null): void {
    this.ctx.prep(`UPDATE plans SET card=? WHERE id=?`).run(JSON.stringify(card), id);
    if (picture !== null) this.pictures.write(id, JSON.stringify(picture));
    else if (card.picture === null) this.pictures.remove(id);
    this.plans.changed(id);
  }

  getPlanPicture(id: string): PlanPicture | null {
    return this.getPlan(id)?.card?.picture ? storedPicture(this.pictures.read(id)) : null;
  }

  setPlanConflicts(id: string, conflicts: string | null): void {
    this.ctx.prep(`UPDATE plans SET conflicts=? WHERE id=?`).run(conflicts, id);
    this.plans.changed(id);
  }

  /** Records a feature supervisor's review of the plan (`review`) or check of the whole (`check`). */
  setFeatureReview(
    id: string,
    which: 'review' | 'check',
    review: { status: FeatureReviewStatus; feature: number | null; note: string | null },
  ): void {
    const column = which === 'review' ? 'feature_review' : 'feature_check';
    this.ctx.prep(`UPDATE plans SET ${column}=? WHERE id=?`).run(JSON.stringify({ ...review, at: this.ctx.now() }), id);
    this.plans.changed(id);
  }

  /** Records that the feature supervisor sent the plan back. `setPlanStatus` to `planning` clears it, so this comes after. */
  setFeatureSentBack(id: string, sentBack: readonly FeatureSentBack[]): void {
    this.ctx.prep(`UPDATE plans SET feature_sent_back=? WHERE id=?`).run(JSON.stringify(sentBack), id);
    this.plans.changed(id);
  }

  /** Records a replan from scratch asked for (`pending`), or settles it once its planner has written. */
  setFreshReplan(id: string, fresh: FreshReplan): void {
    this.ctx.prep(`UPDATE plans SET fresh_replan=? WHERE id=?`).run(JSON.stringify(fresh), id);
    this.plans.changed(id);
  }

  setPlanStatusComment(id: string, ref: string): Plan | null {
    const row = this.ctx.prep(`SELECT * FROM plans WHERE id=?`).get(id) as PlanRow | undefined;
    if (!row) return null;
    const updatedAt = this.ctx.now();
    this.ctx.prep(`UPDATE plans SET status_comment_ref=?, updated_at=? WHERE id=?`).run(ref, updatedAt, id);
    this.plans.changed(id);
    return { ...rowToPlan(row), statusCommentRef: ref, updatedAt };
  }

  rollUpPlanStatus(planId: string): Plan | null {
    const row = this.ctx.prep(`SELECT * FROM plans WHERE id=?`).get(planId) as PlanRow | undefined;
    if (!row) return null;
    const plan = rowToPlan(row);
    if (plan.status !== 'active' && plan.status !== 'complete') return null;
    const parts = liveParts(this.listPlanParts(planId));
    if (parts.length === 0) return null;
    const next: PlanStatus = parts.every(partSettled) ? 'complete' : 'active';
    if (next === plan.status) return null;
    return this.setPlanStatus(planId, next);
  }
}

/** On the boot `plans.feature_check` arrives, plans already finished are settled `none`, never checked late. */
export function settleChecksFromBeforeTheColumn(db: Database.Database, now: string): void {
  db.prepare(
    `UPDATE plans SET feature_check = ? WHERE feature_check IS NULL AND status IN ('complete', 'abandoned')`,
  ).run(JSON.stringify({ status: 'none', feature: null, note: null, at: now }));
}
