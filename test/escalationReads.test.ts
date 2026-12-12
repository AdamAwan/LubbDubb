import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { Store } from '../src/store/store.js';

function ask(store: Store, agentId: string | null, answered: boolean): string {
  const esc = store.escalations.createEscalation({
    type: 'answer_question',
    prompt: 'which way?',
    context: { originRef: 'issue:7' },
    agentId,
    taskId: null,
  });
  if (answered) store.escalations.answerEscalation(esc.id, 'left');
  return esc.id;
}

test("an agent's escalations are read by agent, not by filtering every escalation", () => {
  const store = new Store(':memory:');
  const first = ask(store, 'agent-a', true);
  const second = ask(store, 'agent-a', false);
  ask(store, 'agent-b', true);
  ask(store, null, false);
  const mine = store.escalations.escalationsOfAgent('agent-a').map((e) => e.id);
  assert.deepEqual(mine.sort(), [first, second].sort());
  assert.deepEqual(store.escalations.escalationsOfAgent('agent-c'), []);
});

test('the pets scan reads only when each answered escalation was answered', () => {
  const store = new Store(':memory:');
  const answered = ask(store, 'agent-a', true);
  ask(store, 'agent-a', false);
  const times = store.escalations.answeredEscalationTimes();
  assert.equal(times.length, 1);
  assert.equal(times[0]!.id, answered);
  assert.equal(times[0]!.answeredAt, store.escalations.getEscalation(answered)!.answeredAt);
});

test('the open and per-agent reads use an index rather than scanning every escalation', () => {
  const dir = mkdtempSync(join(tmpdir(), 'esc-reads-'));
  try {
    const path = join(dir, 'db.sqlite');
    new Store(path).close();
    const db = new Database(path, { readonly: true });
    const plan = (sql: string): string =>
      (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((r) => r.detail).join(' | ');
    assert.match(plan(`SELECT * FROM escalations WHERE status='open'`), /USING INDEX idx_escalations_status/);
    assert.match(plan(`SELECT * FROM escalations WHERE agent_id='a'`), /USING INDEX idx_escalations_agent/);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a goal’s decisions are found through the origin index, its parts’ included', () => {
  const dir = mkdtempSync(join(tmpdir(), 'decision-reads-'));
  try {
    const path = join(dir, 'db.sqlite');
    const store = new Store(path);
    const decide = (originRef: string): void => {
      store.decisions.recordDecision({
        cycleId: 'c1',
        action: { type: 'noop', originRef } as never,
        outcome: 'executed',
        detail: '',
      });
    };
    decide('issue:7');
    decide('issue:7:part:a');
    decide('issue:70');
    decide('issue:8');
    const refs = store.decisions
      .listDecisionsForGoal('issue:7')
      .map((d) => (d.action as unknown as { originRef: string }).originRef);
    assert.deepEqual(refs.sort(), ['issue:7', 'issue:7:part:a'], 'the goal and its parts, never issue:70');
    store.close();
    const db = new Database(path, { readonly: true });
    const plan = (
      db
        .prepare(
          `EXPLAIN QUERY PLAN SELECT * FROM decisions WHERE json_extract(action, '$.originRef') = ?
             OR (json_extract(action, '$.originRef') > ? AND json_extract(action, '$.originRef') < ?)`,
        )
        .all('issue:7', 'issue:7:', 'issue:7;') as { detail: string }[]
    )
      .map((r) => r.detail)
      .join(' | ');
    assert.match(plan, /USING INDEX idx_decisions_origin/);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a desk's newest run is found on an index, never by reading every run's briefing", () => {
  const dir = mkdtempSync(join(tmpdir(), 'run-reads-'));
  try {
    const path = join(dir, 'db.sqlite');
    new Store(path).close();
    const db = new Database(path, { readonly: true });
    const plan = (sql: string): string =>
      (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((r) => r.detail).join(' | ');
    const newest = (table: string): string =>
      plan(`SELECT id FROM ${table} ORDER BY created_at DESC, rowid DESC LIMIT 1`);
    assert.match(newest('app_error_triage_runs'), /USING INDEX app_error_triage_runs_created/);
    assert.doesNotMatch(newest('app_error_triage_runs'), /TEMP B-TREE/);
    assert.match(newest('bot_pr_risk_runs'), /USING INDEX bot_pr_risk_runs_created/);
    assert.doesNotMatch(newest('bot_pr_risk_runs'), /TEMP B-TREE/);
    assert.match(
      plan(`SELECT subjects FROM app_error_triage_runs WHERE trigger = 'auto' AND created_at >= '2026-12-08'`),
      /USING INDEX app_error_triage_runs_created/,
    );
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
