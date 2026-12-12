import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ErrorRecorder } from '../src/errorLog.js';
import type { ErrorLogEntry, ErrorLogInput } from '../src/types.js';
import { DAY_MS } from '../src/primitives.js';
import { V1BackupRetentionDesk } from '../src/retention/v1BackupRetention.js';
import { adoptV1Database, pruneV1Backups, retireV1Database } from '../src/store/v1Database.js';

// → docs/spec/configuration.md#migrating-from-v1

const V2_DEFAULT = '.lubbdubb/lubbdubb-v2.sqlite';

function dir(): { from: string; to: string; root: string } {
  const root = mkdtempSync(join(tmpdir(), 'v1db-'));
  return { root, from: join(root, 'lubbdubb.sqlite'), to: join(root, V2_DEFAULT) };
}

function inDir<T>(root: string, fn: () => T): T {
  const was = process.cwd();
  process.chdir(root);
  try {
    return fn();
  } finally {
    process.chdir(was);
  }
}

const adopt = (root: string, from: string) => inDir(root, () => adoptV1Database(V2_DEFAULT, from));

test('a first boot with only a v1 database copies it to the v2 path', () => {
  const { root, from, to } = dir();
  writeFileSync(from, 'v1 rows');
  const adopted = adopt(root, from);
  assert.deepEqual(adopted, { copied: true, from: realpathSync(from), to: join(realpathSync(root), V2_DEFAULT) });
  assert.equal(readFileSync(to, 'utf8'), 'v1 rows');
  assert.equal(readFileSync(from, 'utf8'), 'v1 rows');
});

test('a v2 database that already exists is never replaced, even while v1 looks open', () => {
  const { root, from, to } = dir();
  writeFileSync(from, 'v1 rows');
  writeFileSync(`${from}-wal`, '');
  mkdirSync(dirname(to));
  writeFileSync(to, 'v2 rows');
  assert.deepEqual(adopt(root, from), { copied: false });
  assert.equal(readFileSync(to, 'utf8'), 'v2 rows');
});

test('with no v1 database there is nothing to carry over', () => {
  const { root, from, to } = dir();
  assert.deepEqual(adopt(root, from), { copied: false });
  assert.equal(existsSync(to), false);
});

test('a dbPath the operator set is never carried over to', () => {
  const { root, from } = dir();
  writeFileSync(from, 'v1 rows');
  assert.deepEqual(
    inDir(root, () => adoptV1Database('mine.sqlite', from)),
    { copied: false },
  );
  assert.equal(existsSync(join(root, 'mine.sqlite')), false);
});

test('a v1 database still open refuses the boot and copies nothing', () => {
  const { root, from, to } = dir();
  writeFileSync(from, 'v1 rows');
  writeFileSync(`${from}-wal`, '');
  assert.throws(() => adopt(root, from), /Refusing to start: .*still running.*"dbPath"/s);
  assert.equal(existsSync(to), false);
});

test('retiring moves v1 aside under a dated name, and the backup is deleted only once a week old', () => {
  const { root, from } = dir();
  writeFileSync(from, 'v1 rows');
  const at = new Date('2026-12-01T10:20:30.400Z');
  const backup = retireV1Database(from, at);
  assert.equal(backup, join(root, 'lubbdubb.sqlite.migrated-2026-12-01T10-20-30-400Z.bak'));
  assert.equal(existsSync(from), false);
  assert.equal(readFileSync(backup, 'utf8'), 'v1 rows');

  writeFileSync(join(root, 'lubbdubb.sqlite.migrated-garbage.bak'), '');
  writeFileSync(join(root, 'other.sqlite.migrated-2026-01-01T00-00-00-000Z.bak'), '');

  const recorded: ErrorLogInput[] = [];
  const errors: ErrorRecorder = {
    record: (input) => {
      recorded.push(input);
      return input as ErrorLogEntry;
    },
  };
  let now = at.getTime() + 7 * DAY_MS - 1;
  new V1BackupRetentionDesk({ errors, v1Path: from, now: () => now }).run();
  assert.equal(existsSync(backup), true);
  now += 1;
  new V1BackupRetentionDesk({ errors, v1Path: from, now: () => now }).run();
  assert.equal(existsSync(backup), false);
  assert.deepEqual(recorded, []);
  assert.deepEqual(readdirSync(root).sort(), [
    'lubbdubb.sqlite.migrated-garbage.bak',
    'other.sqlite.migrated-2026-01-01T00-00-00-000Z.bak',
  ]);
});

test('pruning a directory that does not exist does nothing', () => {
  const { root } = dir();
  assert.deepEqual(pruneV1Backups(join(root, 'missing', 'lubbdubb.sqlite'), Date.now()), []);
});
