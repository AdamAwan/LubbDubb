import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildMap, indexedReadme, readSpecs } from '../scripts/specMap.js';
import { REPO_ROOT as ROOT } from './support/paths.js';

test('every spec declares a summary and an owns list in its frontmatter', () => {
  const specs = readSpecs(ROOT);

  assert.ok(specs.length > 0);
  for (const spec of specs) assert.ok(spec.summary.length > 0, `${spec.file} has an empty summary`);
});

test('every owns glob matches at least one path', () => {
  const dead = buildMap(ROOT).unmatched.map((g) => `${g.spec}: ${g.glob}`);

  assert.deepEqual(dead, [], `A spec claims a path that does not exist. Fix the glob, or the move that orphaned it.`);
});

test('the most specific glob owns a path', () => {
  const map = buildMap(ROOT, ['src/supervisor/menus.ts', 'src/supervisor/runner.ts', 'src/nowhere.ts']);

  assert.equal(map.owner.get('src/supervisor/menus.ts'), '03-moves.md');
  assert.equal(map.owner.get('src/supervisor/runner.ts'), '02-supervisor.md');
  assert.equal(map.owner.has('src/nowhere.ts'), false);
});

test('the index in docs/README.md is the one the frontmatter generates', async () => {
  const committed = readFileSync(join(ROOT, 'docs/README.md'), 'utf8');

  assert.equal(committed, await indexedReadme(ROOT), 'docs/README.md is stale: run `npm run spec:index`.');
});
