import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setupBootLine, setupSkillIn } from '../src/setup/skill.js';
import { buildSetupReading } from '../src/setup/reading.js';
import type { SetupProbes } from '../src/setup/probes.js';
import { defaultPromptTemplates } from '../src/dispatcher/promptTemplates.js';
import { askQueue } from '../src/server/askReads.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { buildSystem } from './support/system.js';
import { repoPath } from './support/paths.js';
import type { CockpitActions } from '../web/src/cockpit/actions.js';

// → docs/spec/31-setup-health.md#the-setup-skill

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

test('the offer is a link, never a gate: it changes no check and no ask', async () => {
  const config = loadConfig({ dbPath: ':memory:' });
  const system = buildSystem(config, { worktrees: new FakeWorktreeManager() });
  const configFile = join(mkdtempSync(join(tmpdir(), 'offer-')), 'lubbdubb.config.json');
  const reading = (installRoot: string) => {
    const probes: SetupProbes = {
      originUrl: () => Promise.resolve('git@github.com:acme/app.git'),
      isRepo: () => Promise.resolve(true),
      gitEmail: () => Promise.resolve('adam@acme.com'),
      commitFor: () => Promise.resolve('4f2a91c'),
      remoteHead: () => Promise.resolve('main'),
      agentVersion: () => Promise.resolve({ kind: 'ok', version: '2.1.4' }),
      viewerLogin: () => Promise.resolve('adamawan'),
      installRoot: () => installRoot,
      azSignedIn: () => Promise.resolve(false),
      env: () => undefined,
    };
    return buildSetupReading({
      config,
      store: system.store,
      probes,
      configFile,
      pending: [],
      prompts: defaultPromptTemplates(),
    });
  };
  const offered = await reading(repoPath('.'));
  const plain = await reading(mkdtempSync(join(tmpdir(), 'no-skill-')));
  assert.notEqual(offered.setupSkill, null);
  assert.equal(plain.setupSkill, null);
  const strip = (checks: typeof offered.checks) => checks.map(({ id, verdict }) => ({ id, verdict }));
  assert.deepEqual(strip(offered.checks), strip(plain.checks));
  const asks = (r: typeof offered) => askQueue(system, r).map((row) => [row.kind, row.focusRank]);
  assert.deepEqual(asks(offered), asks(plain));
});

test('the pointed row opens the setup panel, where the link is drawn', async () => {
  const { configDestination } = await import('../web/src/console/askRows.js');
  const opened: unknown[] = [];
  const actions = {
    openPanel: (panel: unknown) => opened.push(['panel', panel]),
    openConfig: (at: unknown) => opened.push(['config', at]),
  } as unknown as CockpitActions;
  const pointed = { id: 'pointed', label: 'Pointed', verdict: 'warn' as const, detail: '' };
  configDestination({ ...pointed, fix: { kind: 'sheet', label: 'Point it at a project' } }, actions).go();
  configDestination(
    { ...pointed, id: 'other', fix: { kind: 'goto', label: 'Open', to: 'config', group: 'git' } },
    actions,
  ).go();
  assert.deepEqual(opened, [
    ['panel', 'setup'],
    ['config', { configTab: 'values', configGroup: 'git' }],
  ]);
});
