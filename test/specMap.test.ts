import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  RETIRED_SPEC_NAMES,
  buildMap,
  indexedReadme,
  isStub,
  ownersQuestion,
  readSpecs,
  unchangedOwners,
} from '../scripts/specMap.js';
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

  assert.equal(map.owner.get('src/supervisor/menus.ts'), 'moves.md');
  assert.equal(map.owner.get('src/supervisor/runner.ts'), 'supervisor.md');
  assert.equal(map.owner.has('src/nowhere.ts'), false);
});

test('the index in docs/README.md is the one the frontmatter generates', async () => {
  const committed = readFileSync(join(ROOT, 'docs/README.md'), 'utf8');

  assert.equal(committed, await indexedReadme(ROOT), 'docs/README.md is stale: run `npm run spec:index`.');
});

test('every spec is named by a slug that was never retired', () => {
  const bad = readSpecs(ROOT)
    .map((s) => s.file)
    .filter((f) => !/^[a-z][a-z0-9-]*\.md$/.test(f) || RETIRED_SPEC_NAMES.includes(f.replace(/\.md$/, '')));

  assert.deepEqual(bad, [], 'A spec is named by a number or a retired slug. Name it by a new slug.');
});

test('a file under a retired name is only a stub pointing at a spec', () => {
  const specs = new Set(readSpecs(ROOT).map((s) => s.file));
  const bad = readdirSync(join(ROOT, 'docs/spec'))
    .filter(isStub)
    .filter((f) => {
      const text = readFileSync(join(ROOT, 'docs/spec', f), 'utf8');
      const targets = [...text.matchAll(/\]\(([a-z0-9-]+\.md)/g)].map((m) => m[1]!);
      return !text.startsWith('# Moved\n') || targets.length === 0 || targets.some((t) => !specs.has(t));
    });

  assert.deepEqual(
    bad,
    [],
    'A retired spec name holds more than a stub. Move what it says into the spec that owns it.',
  );
});

test('every spec owns at least one path, and its title names a thing rather than a change', () => {
  const map = buildMap(ROOT);
  const owning = new Set(map.owner.values());
  const bad = readSpecs(ROOT).flatMap((s) => [
    ...(owning.has(s.file)
      ? []
      : [`${s.file}: owns no path — name the code it owns, or fold it into the spec that does`]),
    ...(/^(?:\d|(?:Proposals?|Stages?|Changes?|Migrat\w*|Remov\w*|v\d)\b)/i.test(s.title)
      ? [`${s.file}: "# ${s.title}" names a change, not a thing that exists`]
      : []),
  ]);

  assert.deepEqual(bad, [], 'docs/spec/development.md#what-a-spec-is');
});

test('the owner check names each owning spec a change left untouched, in one question', () => {
  const owners = unchangedOwners(
    [
      'src/supervisor/runner.ts',
      'src/supervisor/menus.ts',
      'src/supervisor/CLAUDE.md',
      'docs/spec/moves.md',
      'src/nowhere.ts',
    ],
    ROOT,
  );

  assert.deepEqual(
    owners.map((o) => [o.spec.file, o.paths]),
    [['supervisor.md', ['src/supervisor/runner.ts']]],
  );
  assert.match(
    ownersQuestion(owners),
    /src\/supervisor\/runner\.ts, owned by supervisor \(docs\/spec\/supervisor\.md\)/,
  );
  assert.equal(ownersQuestion(unchangedOwners(['src/supervisor/menus.ts', 'docs/spec/moves.md'], ROOT)), '');
});
