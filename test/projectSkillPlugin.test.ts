import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakePluginCli } from '../src/plugin/fakePluginCli.js';
import { resolveProjectSkills, validateSkillName } from '../src/skills/projectSkills.js';
import { ScriptLibrary } from '../src/sources/library.js';
import { loadConfig } from './support/config.js';

// → docs/spec/07-project-knowledge.md#where-a-skill-lives, docs/spec/07-project-knowledge.md#a-skill-plugin

const PLUGIN = { name: 'acme-skills', marketplace: 'acme', source: 'acme/claude-plugins' };

function skill(dir: string, name: string): void {
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, name, 'SKILL.md'), `# ${name}\n`);
}

function withRepo(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-skill-plugin-'));
  return run(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}

test('with no plugin declared, the skills are the .claude/skills folders and claude is never asked', () =>
  withRepo(async (dir) => {
    skill(join(dir, '.claude', 'skills'), 'proof-plan');
    mkdirSync(join(dir, '.claude', 'skills', 'not-a-skill'));
    const cli = new FakePluginCli();
    const skills = await resolveProjectSkills(dir, { name: '', marketplace: '', source: '' }, cli);
    assert.deepEqual(skills.list(), ['proof-plan']);
    assert.deepEqual(cli.calls, []);
  }));

test('a declared plugin that is installed adds its skills as plugin:skill', () =>
  withRepo(async (dir) => {
    skill(join(dir, '.claude', 'skills'), 'lubbdubb-supervisor');
    const root = join(dir, 'cache', 'acme-skills');
    skill(join(root, 'skills'), 'proof-plan');
    skill(join(root, 'extra'), 'test-local');
    mkdirSync(join(root, '.claude-plugin'));
    writeFileSync(
      join(root, '.claude-plugin', 'plugin.json'),
      JSON.stringify({ name: 'acme-skills', skills: './extra' }),
    );
    const cli = new FakePluginCli();
    cli.installed = [{ id: 'acme-skills@acme', version: '1.0.0', scope: 'user', enabled: true, installPath: root }];
    const skills = await resolveProjectSkills(dir, PLUGIN, cli);
    assert.deepEqual(skills.list(), ['acme-skills:proof-plan', 'acme-skills:test-local', 'lubbdubb-supervisor']);
    assert.equal(skills.has('acme-skills:proof-plan'), true);
    assert.equal(skills.has('proof-plan'), false, 'a plugin skill is named with its plugin');
  }));

test('a declared plugin that is missing, disabled or only local refuses start-up with the install command', () =>
  withRepo(async (dir) => {
    const cli = new FakePluginCli();
    const install =
      /claude plugin marketplace add acme\/claude-plugins && claude plugin install acme-skills@acme --scope user/;
    await assert.rejects(resolveProjectSkills(dir, PLUGIN, cli), (err: Error) => {
      assert.match(err.message, /^Refusing to start: skillPlugin names acme-skills@acme/);
      assert.match(err.message, /not installed for this user/);
      assert.match(err.message, install);
      return true;
    });
    cli.installed = [{ id: 'acme-skills@acme', version: '1', scope: 'local', installPath: dir }];
    await assert.rejects(resolveProjectSkills(dir, PLUGIN, cli), /not installed for this user/);
    cli.installed = [{ id: 'acme-skills@acme', version: '1', scope: 'user', enabled: false, installPath: dir }];
    await assert.rejects(resolveProjectSkills(dir, PLUGIN, cli), /disabled; enable it with claude plugin enable/);
    cli.refuse.set('plugin list', { code: 1, stdout: '', stderr: 'no claude' });
    await assert.rejects(resolveProjectSkills(dir, PLUGIN, cli), /claude plugin list failed.*no claude/);
  }));

test('a skill key takes a plain name or plugin:skill, and the plugin block is checked at load', () => {
  validateSkillName('k', 'test-local');
  validateSkillName('k', 'acme-skills:test-local');
  for (const bad of ['', 'a:b:c', ':x', 'x/y', '/test-local'])
    assert.throws(() => validateSkillName('k', bad), /k: must be a skill name/);
  assert.throws(
    () => loadConfig({ skillPlugin: { name: 'acme-skills', marketplace: '', source: '' } }),
    /skillPlugin\.marketplace/,
  );
  assert.throws(() => loadConfig({ localQueue: { skill: 'a b' } as never }), /localQueue\.skill/);
  assert.throws(() => loadConfig({ sources: { folder: '../elsewhere' } as never }), /sources\.folder/);
  const config = loadConfig();
  assert.equal(config.supervisor.proofPlanSkill, 'proof-plan');
  assert.equal(config.supervisor.previewSkill, 'preview');
  assert.equal(config.localQueue.skill, 'test-local');
  assert.equal(config.sources.skill, 'lubbdubb-sources');
  assert.equal(config.sources.folder, '.claude/skills/lubbdubb-sources');
});

test('the project scripts are read from sources.folder', () =>
  withRepo(async (dir) => {
    const folder = join(dir, 'tools', 'sources');
    mkdirSync(join(folder, 'scripts'), { recursive: true });
    writeFileSync(join(folder, 'scripts', 'count.mjs'), 'console.log("{}")\n');
    writeFileSync(
      join(folder, 'sources.json'),
      JSON.stringify({ scripts: [{ name: 'count', description: 'counts', kind: 'lookup' }] }),
    );
    const bad: string[] = [];
    const library = new ScriptLibrary(
      join(dir, 'local'),
      dir,
      () => 'tools/sources',
      (w) => bad.push(w),
    );
    assert.deepEqual(
      library.list().map((s) => [s.name, s.origin, s.path]),
      [['count', 'project', join(folder, 'scripts', 'count.mjs')]],
    );
    assert.deepEqual(bad, []);
    await Promise.resolve();
  }));
