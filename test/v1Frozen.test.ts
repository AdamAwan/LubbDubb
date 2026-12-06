import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { REPO_ROOT } from './support/paths.js';

const V1 = join(REPO_ROOT, 'docs/v1');

const FROZEN_DIGEST = '34f8f89dfded08eb9ee1424917eafac9388f3d12e722e52d500383f5ce8c53b1';

function digestOfV1(): string {
  const files = readdirSync(V1, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(V1, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(`${file}\0`);
    hash.update(`${readFileSync(join(V1, file), 'utf8').replace(/\r\n/g, '\n')}\0`);
  }
  return hash.digest('hex');
}

test('docs/v1 is frozen: no file in it is added, removed or edited', () => {
  assert.equal(
    digestOfV1(),
    FROZEN_DIGEST,
    'docs/v1/ changed. It is a frozen record: specify a change to inherited behaviour in docs/spec/ instead (docs/spec/10-development.md#where-a-change-is-specified)',
  );
});
