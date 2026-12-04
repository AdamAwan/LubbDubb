import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { backfillTaskDispatchKind, TASK_COLUMNS } from '../src/store/tasks.js';
import { ensureColumns } from '../src/store/migrate.js';
import { SCHEMA } from '../src/store/schema.js';

const T = '2026-08-04T09:00:00.000Z';

function legacyDb(originRef: string | null, dispatchReason: string | null) {
  const db = new Database(':memory:');
  db.exec(SCHEMA);
  ensureColumns(db, TASK_COLUMNS);
  db.prepare(
    `INSERT INTO tasks (id, kind, title, prompt, branch, origin_ref, dispatch_reason, status, created_at, updated_at)
     VALUES ('t1', 'code', 'Fix CI', 'p', 'b', @originRef, @dispatchReason, 'done', @t, @t)`,
  ).run({ originRef, dispatchReason, t: T });
  return db;
}

function readBack(db: Database.Database) {
  return db.prepare(`SELECT rule, ci_checks FROM tasks WHERE id='t1'`).get() as {
    rule: string | null;
    ci_checks: string | null;
  };
}

test('the boot backfill seeds rule and checks on tasks that predate the columns', () => {
  const db = legacyDb('pr:41:ci', 'PR #41 has failing CI (dotnet test, Qodana) and no agent is on it.');
  backfillTaskDispatchKind(db);

  const row = readBack(db);
  assert.equal(row.rule, 'pr-ci-failing');
  assert.deepEqual(JSON.parse(row.ci_checks ?? 'null'), ['dotnet test', 'Qodana']);
});

test('a waiting-gate dispatch is backfilled from its own sentence', () => {
  const db = legacyDb(
    'pr:41:ci-gate',
    'PR #41 has a check waiting on an action (PR-Agent-Reviewed) and no agent is on it.',
  );
  backfillTaskDispatchKind(db);

  const row = readBack(db);
  assert.equal(row.rule, 'pr-ci-gate');
  assert.deepEqual(JSON.parse(row.ci_checks ?? 'null'), ['PR-Agent-Reviewed']);
});

test('an unrecognised dispatch reason leaves the checks unset', () => {
  const db = legacyDb('pr:41:ci', 'CI is unhappy about something.');
  backfillTaskDispatchKind(db);

  const row = readBack(db);
  assert.equal(row.rule, 'pr-ci-failing', 'the structural half still lands');
  assert.equal(row.ci_checks, null, 'and the prose half declines rather than inventing a check');
});

test('the backfill only ever fills nulls', () => {
  const db = legacyDb('pr:41:ci', 'PR #41 has failing CI (something, else) and no agent is on it.');
  db.prepare(`UPDATE tasks SET rule='pr-ci-failing', ci_checks='["Qodana"]' WHERE id='t1'`).run();

  backfillTaskDispatchKind(db);

  assert.deepEqual(
    JSON.parse(readBack(db).ci_checks ?? 'null'),
    ['Qodana'],
    'the recorded value wins over the sentence',
  );
});
