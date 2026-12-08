import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { Store } from '../src/store/store.js';
import { buildSystem } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { goalRecord } from '../src/retro/record.js';
import type { Task } from '../src/types.js';

function clockAt(start: number): { now: () => string; advance: (ms: number) => void } {
  let t = start;
  return { now: () => new Date(t).toISOString(), advance: (ms) => void (t += ms) };
}

function seed(store: Store, originRef: string | null, status: Task['status'], branch = 'b'): Task {
  return store.tasks.createTask({ kind: 'code', title: originRef ?? 't', prompt: 'p', branch, originRef, status });
}

const FULL_READ = /^SELECT .*FROM tasks ORDER BY created_at DESC/s;

function countFullReads(): { reads: () => number; restore: () => void } {
  const probe = new Database(':memory:');
  const proto = Object.getPrototypeOf(probe.prepare('SELECT 1')) as { all: (...args: unknown[]) => unknown };
  probe.close();
  const original = proto.all;
  let reads = 0;
  proto.all = function (this: { source: string }, ...args: unknown[]) {
    if (FULL_READ.test(this.source)) reads += 1;
    return original.apply(this, args);
  };
  return { reads: () => reads, restore: () => void (proto.all = original) };
}

test('listTasks reads the table once, and a write re-reads only its own row', () => {
  const store = new Store(':memory:', clockAt(Date.parse('2026-01-01T00:00:00Z')).now);
  const counter = countFullReads();
  try {
    const first = seed(store, 'issue:1', 'running');
    const a = store.tasks.listTasks();
    const b = store.tasks.listTasks();
    assert.equal(a[0], b[0], 'a second read between writes hands back the same rows');
    assert.equal(counter.reads(), 1);
    assert.ok(Object.isFrozen(a[0]), 'a shared row cannot be edited by a caller');

    const second = seed(store, 'issue:2', 'queued');
    const c = store.tasks.listTasks();
    assert.deepEqual(
      c.map((t) => t.id),
      [first.id, second.id],
      'a created task takes its place in the order: same instant, so by rowid',
    );

    store.tasks.updateTask(first.id, { status: 'done' });
    const d = store.tasks.listTasks();
    assert.equal(d.find((t) => t.id === first.id)?.status, 'done', 'an updated task is re-read');
    assert.equal(a.find((t) => t.id === first.id)?.status, 'running', 'and an earlier holder keeps its snapshot');
    assert.equal(counter.reads(), 1, 'neither write re-read the whole table');
  } finally {
    counter.restore();
    store.close();
  }
});

test('listTasksTouchedSince is the active set plus whatever changed after the instant', () => {
  const clock = clockAt(Date.parse('2026-01-01T00:00:00Z'));
  const store = new Store(':memory:', clock.now);
  try {
    const oldDone = seed(store, 'issue:1', 'done');
    const oldRunning = seed(store, 'issue:2', 'running');
    const settlesLater = seed(store, 'issue:3', 'running');
    clock.advance(60_000);
    const since = clock.now();
    clock.advance(1_000);
    store.tasks.updateTask(settlesLater.id, { status: 'done' });
    const fresh = seed(store, 'issue:4', 'failed');

    const ids = store.tasks.listTasksTouchedSince(since).map((t) => t.id);
    assert.deepEqual(ids.sort(), [oldRunning.id, settlesLater.id, fresh.id].sort());
    assert.ok(!ids.includes(oldDone.id), 'a task settled before the instant is not read');
    assert.equal(new Set(ids).size, ids.length, 'an active task changed since is read once');
  } finally {
    store.close();
  }
});

test("a goal's retrospective reads its own tasks, and nobody else's", () => {
  const store = new Store(':memory:', clockAt(Date.parse('2026-01-01T00:00:00Z')).now);
  try {
    const mine = [seed(store, 'issue:12', 'done'), seed(store, 'issue:12:part:api', 'done')];
    const neighbour = seed(store, 'issue:120', 'done');
    seed(store, 'issue:1', 'done');
    seed(store, 'pr:12', 'done');
    store.agents.createAgent({ taskId: mine[1]!.id, cwd: '/w', pid: null });
    store.agents.createAgent({ taskId: neighbour.id, cwd: '/w', pid: null });
    assert.equal(goalRecord(store, 'issue:12').agentCount, 1);
    assert.deepEqual(
      store.tasks
        .listGoalTasks('issue:12', [])
        .map((t) => t.id)
        .sort(),
      mine.map((t) => t.id).sort(),
    );
  } finally {
    store.close();
  }
});

test('a cycle that writes no task reads the table at most once, and the next reads it not at all', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-'));
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
  const counter = countFullReads();
  try {
    system.runtimeControl.apply({ paused: true });
    system.connector.inject({ kind: 'new_issue', number: 901, title: 'Add login' });
    await system.harness.runCycle('manual');
    assert.equal(counter.reads(), 1, `a cycle read the whole table ${counter.reads()} times`);

    const before = counter.reads();
    await system.harness.runCycle('manual');
    assert.equal(counter.reads(), before, 'nothing was written, so nothing is re-read');
  } finally {
    counter.restore();
    system.store.close();
  }
});

test('every statement that writes tasks is in TaskStore, and re-reads its row', () => {
  const files = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(`${d}/${e.name}`) : e.name.endsWith('.ts') ? [`${d}/${e.name}`] : [],
    );
  const WRITE = /\b(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE|DELETE\s+FROM|REPLACE\s+INTO)\s+tasks\b/;
  const writers = files('src').filter((f) => WRITE.test(readFileSync(f, 'utf8')));
  assert.deepEqual(writers, ['src/store/tasks.ts'], 'a write elsewhere leaves listTasks serving the old table');

  const source = readFileSync('src/store/tasks.ts', 'utf8');
  const body = source.slice(source.indexOf('export class TaskStore'), source.indexOf('\n}\n'));
  const methods = body.split(/\n {2}(?=\w+\()/).slice(1);
  const writing = methods.filter((m) => WRITE.test(m));
  assert.ok(writing.length >= 2, 'createTask and updateTask are found, or this proves nothing');
  for (const m of writing)
    assert.match(m, /this\.summaries\.changed\(/, `${m.slice(0, m.indexOf('('))} must re-read its row`);
});

test("a store from before task_prompts moves each brief out of the task's row, and keeps every row and its order", () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-'));
  const dbPath = join(dir, 'old.sqlite');
  const old = new Database(dbPath);
  old.exec(`CREATE TABLE tasks (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, prompt TEXT NOT NULL, branch TEXT,
    origin_ref TEXT, origin_title TEXT, origin_summary TEXT, dispatch_reason TEXT, status TEXT NOT NULL,
    agent_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, rule TEXT, model TEXT);
    CREATE INDEX idx_tasks_status ON tasks(status);`);
  const insert = old.prepare(
    `INSERT INTO tasks (rowid, id, kind, title, prompt, branch, origin_ref, status, created_at, updated_at, rule, model)
     VALUES (?, ?, 'code', ?, ?, 'b', ?, ?, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', ?, 'opus')`,
  );
  insert.run(7, 'task_live', 'live', 'the live brief', 'issue:1', 'running', 'pr-ci-failing');
  insert.run(3, 'task_old', 'old', '', 'issue:2', 'done', null);
  old.close();

  const store = new Store(dbPath);
  try {
    assert.equal(store.tasks.getTask('task_live')?.prompt, 'the live brief');
    assert.equal(store.tasks.getTask('task_old')?.prompt, '', 'a compacted brief stays empty');
    assert.equal(store.tasks.getTask('task_live')?.rule, 'pr-ci-failing', 'a carried column keeps its value');
    assert.equal(store.tasks.getTask('task_live')?.mcpServers, null, 'a column the old table lacked is null');
    assert.deepEqual(
      store.tasks.listTasks().map((t) => t.id),
      ['task_old', 'task_live'],
      'one instant, so by rowid: the rowids came across',
    );
    assert.equal(store.tasks.findActiveTaskByOrigin('issue:1')?.prompt, 'the live brief');
  } finally {
    store.close();
  }
  const after = new Database(dbPath, { readonly: true });
  try {
    const columns = (after.prepare(`PRAGMA table_info(tasks)`).all() as { name: string }[]).map((c) => c.name);
    assert.ok(!columns.includes('prompt'), 'the list scan no longer steps over every brief');
    const indexes = (after.prepare(`PRAGMA index_list(tasks)`).all() as { name: string }[]).map((i) => i.name);
    assert.ok(indexes.includes('idx_tasks_status'), 'the indexes are rebuilt on the new table');
    assert.equal(
      (after.prepare(`SELECT count(*) AS n FROM task_prompts`).get() as { n: number }).n,
      1,
      'only a brief that was kept is carried',
    );
  } finally {
    after.close();
  }
});

test('a task is written with its brief, and a compacted brief is a deleted row', () => {
  const store = new Store(':memory:', clockAt(Date.parse('2026-01-01T00:00:00Z')).now);
  try {
    const task = seed(store, 'issue:1', 'done');
    const empty = store.tasks.createTask({ kind: 'code', title: 'e', prompt: '', branch: 'b', originRef: null });
    assert.equal(store.tasks.getTask(task.id)?.prompt, 'p');
    assert.equal(store.tasks.getTask(empty.id)?.prompt, '');
    assert.equal(store.tasks.compactTaskPrompts('2027-01-01T00:00:00.000Z', [], 10), 1, 'only the brief that exists');
    assert.equal(store.tasks.getTask(task.id)?.prompt, '');
    assert.equal(store.tasks.listTasks().length, 2, 'the task rows stay');
  } finally {
    store.close();
  }
});
