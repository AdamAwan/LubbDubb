import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { Store } from '../src/store/store.js';

function frozenClock(): () => string {
  return () => '2026-01-01T00:00:00.000Z';
}

function fill(store: Store): void {
  const tasks = [1, 2, 3].map((n) =>
    store.tasks.createTask({ kind: 'code', title: `t${n}`, prompt: 'p', branch: 'b', originRef: `issue:${n}` }),
  );
  const agents = tasks.map((t) => store.agents.createAgent({ taskId: t.id, cwd: '/w', pid: null }));
  store.agents.updateAgent(agents[0]!.id, { status: 'running' });
  store.agents.recordAgentNote(agents[1]!.id, 'reading');
  store.agents.countAgentStep(agents[2]!.id);
  store.tasks.updateTask(tasks[1]!.id, { status: 'done' });
  const escs = [1, 2].map((n) =>
    store.escalations.createEscalation({
      type: 'answer_question',
      prompt: `q${n}`,
      context: { originRef: `issue:${n}` },
      agentId: null,
      taskId: null,
    }),
  );
  store.escalations.answerEscalation(escs[0]!.id, 'yes');
  const props = [1, 2].map((n) =>
    store.escalations.createProposal({
      kind: 'merge',
      ref: `pr:${n}:merge`,
      action: { type: 'merge_pr', prNumber: n } as never,
      escalationId: null,
    }),
  );
  store.escalations.decideProposal(props[1]!.id, 'accepted', null, 'human');
  const asks = [1, 2].map(
    (n) =>
      store.humanTasks.recordHumanTask({
        title: `ask ${n}`,
        detail: 'd',
        agentId: null,
        taskId: null,
        originRef: `issue:${n}`,
      }).task,
  );
  store.humanTasks.settleHumanTask(asks[0]!.id, 'done', null);
  store.humanTasks.reopenHumanTask(asks[0]!.id, 'again');
  for (const n of [1, 2])
    store.runs.recordIssueRun({
      originRef: `issue:${n}`,
      issueNumber: n,
      title: `i${n}`,
      body: 'b',
      labels: [],
      linkedPrNumber: null,
      workItemState: null,
      complete: n === 1,
    });
  store.runs.dismissIssueRun('issue:2');
  const node = (ref: string, status: string) => ({ ref, kind: 'issue' as const, title: ref, status, terminal: false });
  store.graph.recordWorkGraph([node('issue:1', 'open'), node('issue:2', 'open')]);
  store.graph.recordWorkGraph([node('issue:2', 'closed'), node('issue:3', 'open')]);
}

function lists(store: Store): unknown {
  return {
    tasks: store.tasks.listTasks(),
    agents: store.agents.listAgents(),
    escalations: store.escalations.listEscalations(),
    proposals: store.escalations.listProposals(),
    humanTasks: store.humanTasks.listAllHumanTasks(),
    runs: store.runs.listIssueRuns(),
    nodes: store.graph.listWorkNodes(),
  };
}

test('a held list patched write by write reads what a fresh read of the table does', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-held-'));
  const path = join(dir, 'store.db');
  const store = new Store(path, frozenClock());
  try {
    lists(store);
    fill(store);
    const patched = lists(store);
    const reread = new Store(path, frozenClock());
    try {
      assert.deepEqual(patched, lists(reread));
    } finally {
      reread.close();
    }
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("another connection's commit makes a held list read the table again", () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-held-'));
  const path = join(dir, 'store.db');
  const store = new Store(path, frozenClock());
  try {
    const task = store.tasks.createTask({ kind: 'code', title: 't', prompt: 'p', branch: 'b', originRef: 'issue:1' });
    const agent = store.agents.createAgent({ taskId: task.id, cwd: '/w', pid: null });
    assert.equal(store.agents.listAgents()[0]!.status, 'starting');
    const shell = new Database(path);
    shell.prepare(`UPDATE agents SET status='crashed' WHERE id=?`).run(agent.id);
    shell.close();
    assert.equal(store.agents.listAgents()[0]!.status, 'crashed');
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a write rolled back with its transaction leaves nothing in a held list', () => {
  const store = new Store(':memory:', frozenClock());
  try {
    store.tasks.createTask({ kind: 'code', title: 'kept', prompt: 'p', branch: 'b', originRef: 'issue:1' });
    assert.equal(store.tasks.listTasks().length, 1);
    const db = (store as unknown as { db: Database.Database }).db;
    assert.throws(() =>
      db.transaction(() => {
        store.tasks.createTask({ kind: 'code', title: 'gone', prompt: 'p', branch: 'b', originRef: 'issue:2' });
        assert.equal(store.tasks.listTasks().length, 2);
        throw new Error('roll back');
      })(),
    );
    assert.deepEqual(
      store.tasks.listTasks().map((t) => t.title),
      ['kept'],
    );
  } finally {
    store.close();
  }
});

test('no store method writes through db.prepare, which would forget every memoised read', () => {
  const files = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(`${d}/${e.name}`) : e.name.endsWith('.ts') ? [`${d}/${e.name}`] : [],
    );
  const raw = /ctx\.db\s*\.prepare\(\s*([^`]{0,40}`[^`]*`)/gs;
  const write = /\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/;
  const offenders = files('src/store').flatMap((f) =>
    [...readFileSync(f, 'utf8').matchAll(raw)].filter((m) => write.test(m[1]!)).map(() => f),
  );
  assert.deepEqual(offenders, [], 'bind a list as JSON (`IN (SELECT value FROM json_each(?))`) and go through prep');
});
