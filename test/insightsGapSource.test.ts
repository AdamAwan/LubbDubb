import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXTENSION_SLOTS } from '../src/extensions/slots.js';
import { loadExtensions } from '../src/extensions/load.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import type { TurnInput } from '../src/supervisor/brain.js';
import type { Issue } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig } from './support/config.js';
import { gitRepo } from './support/gitRepo.js';
import { ScriptedBrain, type ToolCaller } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/25-insights.md#gaps

const FEATURE = 50;
const GOAL = 12;
const MODULE = -1;
const DOC = 'docs/billing.md';

type Script = (input: TurnInput, call: ToolCaller) => Promise<void>;

async function build(module: boolean): Promise<{ system: System; brain: ScriptedBrain }> {
  const repoRoot = gitRepo();
  mkdirSync(join(repoRoot, 'docs'), { recursive: true });
  writeFileSync(join(repoRoot, DOC), '# Billing\n');
  writeFileSync(
    join(repoRoot, 'ext.mjs'),
    "export default { apiVersion: 1, name: 'modules', slots: { moduleOf(input) { " +
      `return input.item.number === ${FEATURE} ? { module: 'billing', doc: '${DOC}' } : { module: null }; } } };`,
  );
  const base = loadSupervisedConfig({});
  const config = loadSupervisedConfig({
    dbPath: ':memory:',
    auth: { enabled: false } as never,
    repoRoot,
    extensions: module ? ['ext.mjs'] : [],
    supervisor: { ...base.supervisor, moduleExtension: module },
  });
  const brain = new ScriptedBrain();
  const system = buildSystem(config, {
    extensions: await loadExtensions({ paths: config.extensions, book: EXTENSION_SLOTS }),
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    projectConfigFile: join(repoRoot, 'absent.json'),
    supervisorBrain: brain,
    errorMirror: () => {},
  });
  system.connector.inject({ kind: 'new_issue', number: FEATURE, title: 'Billing', body: 'a feature' });
  system.connector.inject({ kind: 'new_issue', number: GOAL, title: 'Story', body: 'a story' });
  const state = await system.connector.getState();
  for (const issue of state.issues as Issue[]) {
    if (issue.number === FEATURE) issue.issueType = 'Feature';
    else {
      issue.issueType = 'User Story';
      issue.parent = {
        number: FEATURE,
        title: 'Billing',
        issueType: 'Feature',
        workItemState: 'Active',
        state: 'open',
      };
    }
  }
  system.store.world.setWorldBaseline(state);
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'news', dedupeKey: `news:${GOAL}` });
  system.supervisor.features.run();
  await system.supervisor.features.settled();
  system.supervisor.modules.run();
  await system.supervisor.modules.settled();
  return { system, brain };
}

async function wakeAll(system: System): Promise<void> {
  for (let i = 0; i < 8 && system.store.supervisor.goalsWithUndeliveredEvents().length > 0; i++) {
    system.supervisor.desk.run();
    await system.supervisor.desk.settled();
  }
}

function scripted(brain: ScriptedBrain, byGoal: Record<number, Script>): void {
  brain.set(async (input, call) => {
    const script = byGoal[input.goal];
    if (script !== undefined) await script(input, call);
    else await call('hold', { reason: 'nothing to do' });
  });
}

function asked(input: TurnInput, kind: string): number | null {
  const id = /Question (\d+) from /.exec(input.message)?.[1];
  return input.message.includes(`[${kind}]`) && id !== undefined ? Number(id) : null;
}

const goalAsks: Script = async (input, call) => {
  if (input.message.includes('[goal_opened]'))
    await call('ask_operator', {
      prompt: 'Retry a failed charge?',
      reason: 'ticket silent',
      situation: 'The ticket leaves this open.',
      expected: 'Pick one',
    });
  else await call('hold', { reason: 'waiting' });
};

function featureForwards(gap: Record<string, unknown>, results: ToolCallResult[] = []): Script {
  return async (input, call) => {
    const id = asked(input, 'goal_question');
    if (id === null) return void (await call('hold', { reason: 'nothing' }));
    for (const bad of [
      { label: 'requirement', line: 'x', source: 'hearsay' },
      { label: 'nothing-missing', line: 'x' },
    ])
      results.push(await call('forward_question', { question: id, gap: bad, reason: 'not mine' }));
    results.push(await call('forward_question', { question: id, gap, reason: 'not mine' }));
  };
}

test('a forward with a source records it beside the gap; an unknown source and nothing-missing are refused', async () => {
  const { system, brain } = await build(false);
  const results: ToolCallResult[] = [];
  scripted(brain, {
    [GOAL]: goalAsks,
    [FEATURE]: featureForwards({ label: 'requirement', line: 'the ticket is silent', source: 'Ticket' }, results),
  });
  await wakeAll(system);

  assert.equal(results.length, 3);
  assert.equal(results[0]!.isError, true);
  assert.match(results[0]!.content[0]!.text, /"hearsay" is not a source; the list is: ticket,/);
  assert.equal(results[1]!.isError, true);
  assert.match(results[1]!.content[0]!.text, /nothing-missing/);
  assert.equal(results[2]!.isError === true, false, results[2]!.content[0]?.text);

  const [card] = system.store.escalations.listOpenEscalations();
  assert.ok(card);
  const subject = `escalation:${card.id}`;
  assert.equal(system.store.labels.useOf('gap', subject)?.label, 'requirement');
  const source = system.store.labels.useOf('source', subject);
  assert.deepEqual(
    { label: source?.label, line: source?.line, goal: source?.goal, by: source?.by },
    { label: 'ticket', line: 'the ticket is silent', goal: GOAL, by: `feature #${FEATURE}` },
  );
});

test('a feature’s source survives passing up to its module, and is recorded when the module leaves it open', async () => {
  const { system, brain } = await build(true);
  scripted(brain, {
    [GOAL]: goalAsks,
    [FEATURE]: featureForwards({ label: 'requirement', line: 'the ticket is silent', source: 'meeting' }),
  });
  await wakeAll(system);

  assert.deepEqual(system.store.modules.question(1)?.gap, {
    label: 'requirement',
    line: 'the ticket is silent',
    source: 'meeting',
  });
  const [card] = system.store.escalations.listOpenEscalations();
  assert.ok(card, 'the module’s turn ended without an answer, so the question was passed on');
  assert.equal(card.context.module, MODULE);
  const subject = `escalation:${card.id}`;
  const source = system.store.labels.useOf('source', subject);
  assert.deepEqual([source?.label, source?.by], ['meeting', `feature #${FEATURE}`]);
});

test('the module’s own gap replaces the feature’s, source and all', async () => {
  const { system, brain } = await build(true);
  scripted(brain, {
    [GOAL]: goalAsks,
    [FEATURE]: featureForwards({ label: 'requirement', line: 'the ticket is silent', source: 'meeting' }),
    [MODULE]: async (input, call) => {
      const id = asked(input, 'feature_question');
      if (id === null) return void (await call('hold', { reason: 'nothing' }));
      assert.equal(system.store.modules.question(id)?.gap?.source, 'meeting');
      const done = await call('forward_question', {
        question: id,
        gap: { label: 'decision', line: 'nobody decided' },
        reason: 'not mine',
      });
      assert.equal(done.isError === true, false, done.content[0]?.text);
    },
  });
  await wakeAll(system);

  const [card] = system.store.escalations.listOpenEscalations();
  assert.ok(card);
  const subject = `escalation:${card.id}`;
  assert.equal(system.store.labels.useOf('gap', subject)?.label, 'decision');
  assert.equal(system.store.labels.useOf('source', subject), null);
});
