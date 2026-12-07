import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { Store } from '../src/store/store.js';

function withClaims(): string {
  const path = join(mkdtempSync(join(tmpdir(), 'lubbdubb-retired-')), 'old.db');
  const db = new Database(path);
  db.exec(`CREATE TABLE pool_claims (fleet_id TEXT NOT NULL, claim TEXT NOT NULL, seen_at TEXT NOT NULL)`);
  db.prepare(`INSERT INTO pool_claims VALUES ('alice@acme-api', 'the flake is the seeded clock', '2026-01-01')`).run();
  db.close();
  return path;
}

function tables(path: string): string[] {
  const db = new Database(path, { readonly: true });
  const names = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as { name: string }[]).map(
    (row) => row.name,
  );
  db.close();
  return names;
}

test('a table a retired arm left behind is dropped on the next boot', () => {
  const path = withClaims();
  assert.ok(tables(path).includes('pool_claims'), 'the fixture is the old shape');

  new Store(path).close();

  const names = tables(path);
  assert.ok(!names.includes('pool_claims'));
  assert.ok(names.includes('pool_digest_rows'));
  assert.ok(names.includes('pool_fleets'));
  assert.ok(names.includes('pool_publications'));
});

test('a database that never had it boots twice with nothing to do', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'lubbdubb-retired-fresh-')), 'fresh.db');
  new Store(path).close();
  new Store(path).close();
  assert.ok(!tables(path).includes('pool_claims'));
});

test("review packs' tables are dropped on the next boot, rows and all", () => {
  const path = join(mkdtempSync(join(tmpdir(), 'lubbdubb-retired-packs-')), 'old.db');
  const db = new Database(path);
  db.exec(`CREATE TABLE review_packs (pr_number INTEGER NOT NULL, head_sha TEXT NOT NULL, document TEXT NOT NULL)`);
  db.exec(`CREATE TABLE review_marks (pr_number INTEGER NOT NULL, path TEXT NOT NULL)`);
  db.exec(`CREATE TABLE review_pack_shares (pr_number INTEGER PRIMARY KEY, head_sha TEXT NOT NULL)`);
  db.prepare(`INSERT INTO review_packs VALUES (7, 'abc', '{}')`).run();
  db.close();

  new Store(path).close();

  const names = tables(path);
  for (const table of ['review_packs', 'review_marks', 'review_pack_shares']) assert.ok(!names.includes(table), table);
  assert.ok(names.includes('scratch_entries'), 'the pad the forks live on is not one of them');
});

test("predictions' and goal criteria's tables are dropped on the next boot", () => {
  const path = join(mkdtempSync(join(tmpdir(), 'lubbdubb-retired-predictions-')), 'old.db');
  const db = new Database(path);
  db.exec(`CREATE TABLE goal_predictions (id TEXT PRIMARY KEY, origin_ref TEXT NOT NULL UNIQUE)`);
  db.exec(`CREATE TABLE goal_reveals (origin_ref TEXT PRIMARY KEY, revealed_at TEXT NOT NULL, predicted INTEGER)`);
  db.exec(`CREATE TABLE goal_criteria (id TEXT PRIMARY KEY, origin_ref TEXT NOT NULL, version INTEGER NOT NULL)`);
  db.exec(`CREATE TABLE goal_criteria_alignments (id TEXT PRIMARY KEY, origin_ref TEXT NOT NULL)`);
  db.exec(`CREATE TABLE goal_criteria_drift (id TEXT PRIMARY KEY, origin_ref TEXT NOT NULL)`);
  db.prepare(`INSERT INTO goal_reveals VALUES ('issue:12', '2026-01-01', 0)`).run();
  db.close();

  new Store(path).close();

  const names = tables(path);
  for (const table of [
    'goal_predictions',
    'goal_reveals',
    'goal_criteria',
    'goal_criteria_alignments',
    'goal_criteria_drift',
  ])
    assert.ok(!names.includes(table), table);
  assert.ok(names.includes('plans'), 'the plans the gate stood in front of are not one of them');
});

test("the obstacle board's tables are dropped on the next boot, blocks and all", () => {
  const path = join(mkdtempSync(join(tmpdir(), 'lubbdubb-retired-obstacles-')), 'old.db');
  const db = new Database(path);
  const retired = [
    'obstacles',
    'obstacle_keys',
    'obstacle_sightings',
    'obstacle_notices',
    'obstacle_blocks',
    'obstacle_conditions',
    'obstacle_writeups',
    'obstacle_readings',
    'obstacle_suggestions',
  ];
  for (const table of retired) db.exec(`CREATE TABLE ${table} (id TEXT)`);
  db.prepare(`INSERT INTO obstacle_blocks VALUES ('issue:12')`).run();
  db.close();

  new Store(path).close();

  const names = tables(path);
  for (const table of retired) assert.ok(!names.includes(table), table);
  assert.ok(names.includes('escalations'), 'a block is an escalation now, and that table stays');
});

test('the ejections table is dropped on the next boot', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'lubbdubb-retired-ejections-')), 'old.db');
  const db = new Database(path);
  db.exec(`CREATE TABLE ejections (id TEXT PRIMARY KEY, origin_ref TEXT NOT NULL)`);
  db.prepare(`INSERT INTO ejections VALUES ('ej-1', 'issue:12')`).run();
  db.close();

  new Store(path).close();

  assert.ok(!tables(path).includes('ejections'));
});

const OLD_FINDINGS = `CREATE TABLE findings (
  id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, task_id TEXT, origin_ref TEXT, kind TEXT NOT NULL, ref TEXT,
  summary TEXT NOT NULL, status TEXT NOT NULL, job_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  ticket_ref TEXT, where_at TEXT, detail TEXT
)`;

test("the agents' old findings and lessons are dropped, and Insights findings can be written", () => {
  const path = join(mkdtempSync(join(tmpdir(), 'lubbdubb-retired-findings-')), 'old.db');
  const db = new Database(path);
  db.exec(OLD_FINDINGS);
  db.exec(`CREATE INDEX idx_findings_status ON findings(status)`);
  db.exec(`CREATE TABLE lessons (id TEXT PRIMARY KEY, body TEXT NOT NULL)`);
  db.prepare(
    `INSERT INTO findings (id, agent_id, kind, summary, status, created_at, updated_at)
     VALUES ('f1', 'a1', 'bug', 'the flake is the clock', 'open', '2026-08-01', '2026-08-01')`,
  ).run();
  db.prepare(`INSERT INTO lessons VALUES ('l1', 'seed the clock')`).run();
  db.close();

  const store = new Store(path);
  store.findings.recordAct({ subject: 'goal:12', checks: [], sentence: 'it trips', action: 'ticket' });
  assert.equal(store.findings.latestActs().get('goal:12')?.action, 'ticket');
  store.close();

  assert.ok(!tables(path).includes('lessons'));
  const reopened = new Store(path);
  assert.equal(reopened.findings.latestActs().size, 1, 'the new table survives the next boot');
  reopened.close();
});

test('every other table retired without a drop is dropped on the next boot', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'lubbdubb-retired-undropped-')), 'old.db');
  const db = new Database(path);
  const retired = [
    'connector_events',
    'pr_review_intake',
    'knowledge_facts',
    'knowledge_asks',
    'knowledge_contradictions',
    'knowledge_corroborations',
    'knowledge_graduations',
    'knowledge_similarities',
  ];
  for (const table of retired) db.exec(`CREATE TABLE ${table} (id TEXT)`);
  db.prepare(`INSERT INTO knowledge_facts VALUES ('k1')`).run();
  db.close();

  new Store(path).close();

  const names = tables(path);
  for (const table of retired) assert.ok(!names.includes(table), table);
});
