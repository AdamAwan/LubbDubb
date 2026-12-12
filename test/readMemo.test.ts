import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { createPrepare } from '../src/store/context.js';

const READ_T = `SELECT id, v FROM t ORDER BY id`;

/** How many times a statement reached SQLite, counted at the shared prototype. */
function countReads(sql: string): { reads: () => number; restore: () => void } {
  const probe = new Database(':memory:');
  const proto = Object.getPrototypeOf(probe.prepare('SELECT 1')) as { all: (...args: unknown[]) => unknown };
  probe.close();
  const original = proto.all;
  let reads = 0;
  proto.all = function (this: { source: string }, ...args: unknown[]) {
    if (this.source === sql) reads += 1;
    return original.apply(this, args);
  };
  return { reads: () => reads, restore: () => void (proto.all = original) };
}

function fixture(path = ':memory:'): { db: Database.Database; prep: (sql: string) => Database.Statement } {
  const db = new Database(path);
  db.exec(`CREATE TABLE IF NOT EXISTS t (id INTEGER PRIMARY KEY, v TEXT); CREATE TABLE IF NOT EXISTS u (id INTEGER)`);
  db.prepare(`INSERT INTO t (v) VALUES ('a')`).run();
  return { db, prep: createPrepare(db) };
}

test('a repeated read is answered from memory until its own table is written', () => {
  const { db, prep } = fixture();
  const counter = countReads(READ_T);
  try {
    assert.deepEqual(prep(READ_T).all(), [{ id: 1, v: 'a' }]);
    prep(READ_T).all();
    assert.equal(counter.reads(), 1, 'the second read is the first one');

    prep(`INSERT INTO u (id) VALUES (?)`).run(1);
    prep(READ_T).all();
    assert.equal(counter.reads(), 1, 'a write to another table leaves it');

    prep(`UPDATE t SET v = ? WHERE id = ?`).run('b', 1);
    assert.deepEqual(prep(READ_T).all(), [{ id: 1, v: 'b' }], 'a write to its table is seen');
    assert.equal(counter.reads(), 2);
  } finally {
    counter.restore();
    db.close();
  }
});

test('a write that goes around prep, or a whole-table delete, forgets everything', () => {
  const { db, prep } = fixture();
  try {
    prep(READ_T).all();
    db.prepare(`UPDATE t SET v = 'c'`).run();
    assert.deepEqual(prep(READ_T).all(), [{ id: 1, v: 'c' }], 'db.prepare');
    db.exec(`UPDATE t SET v = 'd'`);
    assert.deepEqual(prep(READ_T).all(), [{ id: 1, v: 'd' }], 'db.exec');
    prep(`DELETE FROM t`).run();
    assert.deepEqual(prep(READ_T).all(), [], 'a DELETE with no WHERE opens nothing to write, and still clears');
  } finally {
    db.close();
  }
});

test("another connection's commit is seen, though no statement of this one wrote it", () => {
  const dir = mkdtempSync(join(tmpdir(), 'read-memo-'));
  const file = join(dir, 'db.sqlite');
  const { db, prep } = fixture(file);
  try {
    prep(READ_T).all();
    const other = new Database(file);
    other.prepare(`UPDATE t SET v = 'elsewhere'`).run();
    other.close();
    assert.deepEqual(prep(READ_T).all(), [{ id: 1, v: 'elsewhere' }]);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('nothing read inside a transaction outlives its rollback', () => {
  const { db, prep } = fixture();
  try {
    prep(READ_T).all();
    assert.throws(() =>
      db.transaction(() => {
        prep(`UPDATE t SET v = ? WHERE id = ?`).run('rolled back', 1);
        assert.deepEqual(prep(READ_T).all(), [{ id: 1, v: 'rolled back' }], 'the transaction sees its own write');
        throw new Error('abort');
      })(),
    );
    assert.deepEqual(prep(READ_T).all(), [{ id: 1, v: 'a' }]);
  } finally {
    db.close();
  }
});

test('a held answer is shared, so its rows are frozen and each caller gets its own list', () => {
  const { db, prep } = fixture();
  try {
    const first = prep(READ_T).all() as { v: string }[];
    const second = prep(READ_T).all() as { v: string }[];
    assert.notEqual(first, second, 'sorting one list cannot reorder another');
    assert.equal(first[0], second[0]);
    assert.ok(Object.isFrozen(first[0]));
    assert.throws(() => {
      first[0]!.v = 'edited';
    }, TypeError);
  } finally {
    db.close();
  }
});

test("a read that names the clock is never held, nor one in a statement's other modes", () => {
  const { db, prep } = fixture();
  const clock = `SELECT id, datetime('now') AS at FROM t`;
  const counter = countReads(clock);
  try {
    prep(clock).all();
    prep(clock).all();
    assert.equal(counter.reads(), 2);
    assert.deepEqual(prep(`SELECT v FROM t`).pluck().all(), ['a'], 'a plucked statement answers in its own shape');
  } finally {
    counter.restore();
    db.close();
  }
});
