import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adoptV1Database, pruneV1Backups, retireV1Database } from '../src/store/v1Database.js';

// → docs/spec/configuration.md#migrating-from-v1

function dir(): { from: string; to: string; root: string } {
  const root = mkdtempSync(join(tmpdir(), 'v1db-'));
  return { root, from: join(root, 'lubbdubb.sqlite'), to: join(root, 'lubbdubb-v2.sqlite') };
}

const DAY = 86_400_000;

test('a first boot with only a v1 database copies it to the v2 path', () => {
  const { from, to } = dir();
  writeFileSync(from, 'v1 rows');
  const adopted = adoptV1Database({ from, to });
  assert.deepEqual(adopted, { copied: true, from, to });
  assert.equal(readFileSync(to, 'utf8'), 'v1 rows');
  assert.equal(readFileSync(from, 'utf8'), 'v1 rows');
});

test('a v2 database that already exists is never replaced, even while v1 looks open', () => {
  const { from, to } = dir();
  writeFileSync(from, 'v1 rows');
  writeFileSync(`${from}-wal`, '');
  writeFileSync(to, 'v2 rows');
  assert.deepEqual(adoptV1Database({ from, to }), { copied: false });
  assert.equal(readFileSync(to, 'utf8'), 'v2 rows');
});

test('with no v1 database there is nothing to carry over', () => {
  const { from, to } = dir();
  assert.deepEqual(adoptV1Database({ from, to }), { copied: false });
  assert.equal(existsSync(to), false);
});

test('a v1 database still open refuses the boot and copies nothing', () => {
  const { from, to } = dir();
  writeFileSync(from, 'v1 rows');
  writeFileSync(`${from}-wal`, '');
  assert.throws(() => adoptV1Database({ from, to }), /Refusing to start: .*still running.*"dbPath"/s);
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

  assert.deepEqual(pruneV1Backups(from, new Date(at.getTime() + 7 * DAY - 1)), []);
  assert.equal(existsSync(backup), true);
  assert.deepEqual(pruneV1Backups(from, new Date(at.getTime() + 7 * DAY)), [backup]);
  assert.equal(existsSync(backup), false);
  assert.deepEqual(readdirSync(root).sort(), [
    'lubbdubb.sqlite.migrated-garbage.bak',
    'other.sqlite.migrated-2026-01-01T00-00-00-000Z.bak',
  ]);
});

test('pruning a directory that does not exist does nothing', () => {
  const { root } = dir();
  assert.deepEqual(pruneV1Backups(join(root, 'missing', 'lubbdubb.sqlite'), new Date()), []);
});
