import type Database from 'better-sqlite3';

// → docs/spec/14-persistence.md

export function absorbSinglePlanStatus(db: Database.Database): void {
  db.prepare(`UPDATE plans SET status='active' WHERE status='single'`).run();
}

export function backfillWholePlanParts(db: Database.Database, now: string): void {
  const orphans = db
    .prepare(
      `SELECT id, origin_ref, title, status FROM plans
        WHERE status <> 'abandoned'
          AND id NOT IN (SELECT DISTINCT plan_id FROM plan_parts)`,
    )
    .all() as { id: string; origin_ref: string; title: string; status: string }[];
  const insert = db.prepare(
    `INSERT INTO plan_parts (id, plan_id, slug, seq, title, scope, touches, rationale, acceptance,
       acceptance_met, size, expected_kind, profile, outcome_kind, outcome_ref, outcome_summary,
       depends_on, branch, pr_number, status, blocked_reason, blocked_by, task_id, created_at, updated_at)
     VALUES (@id, @planId, @slug, 1, @title, @scope, '[]', NULL, NULL,
       '[]', NULL, NULL, NULL, NULL, NULL, NULL,
       '[]', @branch, NULL, @status, NULL, NULL, NULL, @at, @at)`,
  );
  for (const plan of orphans) {
    const issueNumber = Number(/^issue:(\d+)$/.exec(plan.origin_ref)?.[1]);
    if (!Number.isFinite(issueNumber)) continue;
    const started = plan.status === 'active' || plan.status === 'complete';
    insert.run({
      id: `${plan.id}:${WHOLE_PART_SLUG}`,
      planId: plan.id,
      slug: WHOLE_PART_SLUG,
      title: plan.title,
      scope: 'The whole issue — this plan was written before a plan had parts.',
      branch: started ? `issue/${issueNumber}` : null,
      status: plan.status === 'complete' ? 'merged' : 'ready',
      at: now,
    });
  }
}

const WHOLE_PART_SLUG = 'whole';
