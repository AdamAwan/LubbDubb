import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setupBootLine, setupSkillIn } from '../src/setup/skill.js';
import { repoPath } from './support/paths.js';

// → docs/spec/33-the-setup-skill.md

test('the setup skill is offered from an install that carries it', () => {
  assert.deepEqual(setupSkillIn(repoPath('.')), { folder: repoPath('.'), prompt: '/setup-lubbdubb ' });
});

test('an install without the skill, or with no install root, offers nothing', () => {
  assert.equal(setupSkillIn(mkdtempSync(join(tmpdir(), 'no-skill-'))), null);
  assert.equal(setupSkillIn(null), null);
});

test('boot names the skill only while there is no config file', () => {
  const root = mkdtempSync(join(tmpdir(), 'skill-'));
  mkdirSync(join(root, '.claude/skills/setup-lubbdubb'), { recursive: true });
  writeFileSync(join(root, '.claude/skills/setup-lubbdubb/SKILL.md'), '---\nname: setup-lubbdubb\n---\n');
  const skill = setupSkillIn(root);
  assert.ok((setupBootLine(false, skill) ?? '').endsWith(`open Claude Code in ${root} and run /setup-lubbdubb`));
  assert.equal(setupBootLine(true, skill), null);
  assert.equal(setupBootLine(false, null), null);
});
