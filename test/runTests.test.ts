import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { repoPath } from './support/paths.js';

// → docs/spec/10-development.md#test-temp-files

const RUNNER = repoPath('scripts', 'runTests.ts');
const CHILD = `const { mkdtempSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
writeFileSync(join(mkdtempSync(join(tmpdir(), 'leak-')), 'f'), 'x');
console.log(tmpdir());
process.exit(Number(process.argv[1]));`;

// tsx keeps its compile cache in the runner's own temp directory, outside the root it hands the run.
function left(base: string): string[] {
  return readdirSync(base).filter((name) => !name.startsWith('tsx-'));
}

function run(base: string, exitCode: number): { status: number | null; childTmp: string } {
  const out = spawnSync(
    process.execPath,
    ['--import', 'tsx', RUNNER, process.execPath, '-e', CHILD, String(exitCode)],
    {
      cwd: repoPath(),
      env: { ...process.env, TMPDIR: base, TMP: base, TEMP: base },
      encoding: 'utf8',
    },
  );
  return { status: out.status, childTmp: out.stdout.trim() };
}

for (const exitCode of [0, 3]) {
  test(`a run that exits ${exitCode} leaves nothing in the temp directory it was given`, () => {
    const base = mkdtempSync(join(tmpdir(), 'runner-'));
    const { status, childTmp } = run(base, exitCode);
    assert.equal(status, exitCode, 'the run keeps its exit code');
    assert.ok(
      childTmp.startsWith(join(base, 'ldt-')),
      `the run's temp root is an ldt- root under the base: ${childTmp}`,
    );
    assert.equal(existsSync(childTmp), false, 'the root is removed');
    assert.deepEqual(left(base), []);
  });
}

test('a run removes an ldt- root left over twelve hours ago and keeps a fresh one', () => {
  const base = mkdtempSync(join(tmpdir(), 'runner-'));
  const stale = join(base, 'ldt-stale');
  const fresh = join(base, 'ldt-fresh');
  mkdirSync(stale);
  mkdirSync(fresh);
  const thirteenHoursAgo = new Date(Date.now() - 13 * 60 * 60 * 1000);
  utimesSync(stale, thirteenHoursAgo, thirteenHoursAgo);
  run(base, 0);
  assert.deepEqual(left(base), ['ldt-fresh']);
});
