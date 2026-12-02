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
