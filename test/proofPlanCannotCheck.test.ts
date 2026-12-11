import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleRequest, type ToolCallResult } from '../src/mcp/protocol.js';
import { buildSupervisorTools } from '../src/supervisor/tools.js';
import { ProjectSkills } from '../src/skills/projectSkills.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/04-post-merge.md#the-proof-plan, docs/spec/07-project-knowledge.md#what-the-project-supplies

const GOAL = 12;

const PLAN = {
  items: [{ id: 'smoke', kind: 'test', looksFor: 'effect', what: 'It downloads', how: 'curl', passWhen: 'a 200' }],
  doneWhen: 'The smoke passes',
  reason: 'r',
};

function withSystem(skill: boolean | 'plugin', run: (sys: System) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-cannot-check-'));
  if (skill === true) {
    mkdirSync(join(dir, '.claude', 'skills', 'proof-plan'), { recursive: true });
    writeFileSync(join(dir, '.claude', 'skills', 'proof-plan', 'SKILL.md'), '# proof plan\n');
  }
  const pluginRoot = join(dir, 'plugin');
  if (skill === 'plugin') {
    mkdirSync(join(pluginRoot, 'skills', 'plans'), { recursive: true });
    writeFileSync(join(pluginRoot, 'skills', 'plans', 'SKILL.md'), '# proof plan\n');
  }
  const sys = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      dbPath: ':memory:',
      repoRoot: dir,
      heartbeatIntervalMs: 999_999,
      ...(skill === 'plugin' ? { supervisor: { proofPlanSkill: 'acme-skills:plans' } as never } : {}),
    }),
    {
      worktrees: new FakeWorktreeManager(),
      projectConfigFile: join(dir, 'absent.json'),
      errorMirror: () => {},
      projectSkills: new ProjectSkills(dir, { name: 'acme-skills', root: pluginRoot }),
    },
  );
  return run(sys).finally(() => {
    sys.store.close();
    rmSync(dir, { recursive: true, force: true });
  });
}

async function write(sys: System, args: Record<string, unknown>): Promise<ToolCallResult> {
  const answer = await handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'proof_plan_write', arguments: args } },
    buildSupervisorTools(sys.supervisor.deps, { goal: GOAL, wakeId: 't' }),
  );
  return answer?.result as ToolCallResult;
}

test('without a proof-plan skill, a plan must say what it cannot check, and the card shows it', () =>
  withSystem(false, async (sys) => {
    const bare = await write(sys, PLAN);
    assert.equal(bare.isError, true);
    assert.match(bare.content[0]?.text ?? '', /no proof-plan skill/);
    assert.equal((await write(sys, { ...PLAN, cannotCheck: '  ' })).isError, true);
    assert.equal(sys.store.supervisor.newestProofPlan(GOAL), null);

    const ok = await write(sys, { ...PLAN, cannotCheck: 'Nothing in telemetry: no watch skill' });
    assert.equal(ok.isError, undefined, ok.content[0]?.text);
    assert.equal(sys.store.supervisor.newestProofPlan(GOAL)?.cannotCheck, 'Nothing in telemetry: no watch skill');
    const card = sys.store.escalations.listOpenEscalations()[0];
    assert.match(card?.prompt ?? '', /\nCannot check: Nothing in telemetry: no watch skill$/);
  }));

test('with the project’s proof-plan skill, cannotCheck is optional', () =>
  withSystem(true, async (sys) => {
    const ok = await write(sys, PLAN);
    assert.equal(ok.isError, undefined, ok.content[0]?.text);
    assert.equal(sys.store.supervisor.newestProofPlan(GOAL)?.cannotCheck, null);
    assert.doesNotMatch(sys.store.escalations.listOpenEscalations()[0]?.prompt ?? '', /Cannot check/);
  }));

test('a proof plan skill named plugin:skill is found in the declared plugin', () =>
  withSystem('plugin', async (sys) => {
    const ok = await write(sys, PLAN);
    assert.equal(ok.isError, undefined, ok.content[0]?.text);
  }));

test('a plain proof-plan folder does not stand in for a configured plugin skill', () =>
  withSystem(true, async (sys) => {
    sys.config.supervisor.proofPlanSkill = 'acme-skills:plans';
    const bare = await write(sys, PLAN);
    assert.equal(bare.isError, true);
    assert.match(bare.content[0]?.text ?? '', /no acme-skills:plans skill/);
  }));
