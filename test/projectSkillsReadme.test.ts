import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { CONFIG_FIELDS } from '../src/config/configFields.js';
import { repoPath, repoText } from './support/paths.js';

const README = repoText('docs/project-skills/README.md');

test('every starting-set skill has its own section in the project-skills README', () => {
  const folders = readdirSync(repoPath('docs/project-skills'), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
  const missing = folders.filter((name) => !README.includes(`### \`${name}\``));
  assert.deepEqual(
    missing,
    [],
    'add a "### `<name>`" section to docs/project-skills/README.md: who reads it, what it gets you, without it, advice',
  );
});

test('every skill config key is named in the project-skills README', () => {
  const missing = CONFIG_FIELDS.map((f) => f.path)
    .filter((path) => /skill$/i.test(path))
    .filter((path) => !README.includes(`\`${path}\``));
  assert.deepEqual(
    missing,
    [],
    'name each skill config key in docs/project-skills/README.md and say what the project supplies for it',
  );
});
