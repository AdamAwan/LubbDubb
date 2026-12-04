import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Spawner } from '../src/agents/streamJsonSession.js';
import type { Config } from '../src/config/config.js';
import { DEFAULT_SOURCES } from '../src/sources/sources.js';
import { renderFeatureWakeMessage } from '../src/supervisor/feature/featureWake.js';
import type { Issue } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { FakeStreamSpawner, type FakeStreamChild } from './support/fakeStream.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/22-feature-supervisor.md#sources

const FEATURE = 50;
const GOAL = 12;
const TOOLS = ['mcp__crm__search', 'mcp__logs__query'];

interface Bench {
  system: System;
  turns: FakeStreamChild[];
}

function bench(sources: Partial<Config['sources']>): Bench {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-sources-'));
  writeFileSync(join(dir, 'sources.mcp.json'), JSON.stringify({ mcpServers: { crm: {}, logs: {} } }));
  const fake = new FakeStreamSpawner();
  const spawn: Spawner = (command, args, opts) => {
    const child = fake.spawn(command, args, opts) as FakeStreamChild;
    setImmediate(() => {
      child.result();
      child.exit(0);
    });
    return child;
  };
  const system = buildSystem(
    loadConfig({
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      sources: { ...DEFAULT_SOURCES, ...sources },
    }),
    {
      worktrees: new FakeWorktreeManager(),
      gitObserver: new FakeGitObserver(),
      supervisorSpawner: spawn,
      errorMirror: () => {},
    },
  );
  return { system, turns: fake.spawned };
}

async function featureAndGoalWake(system: System): Promise<void> {
  system.connector.inject({ kind: 'new_issue', number: FEATURE, title: 'Account export', body: 'Export.' });
  system.connector.inject({ kind: 'new_issue', number: GOAL, title: 'Story', body: 'story' });
  const state = await system.connector.getState();
  for (const issue of state.issues as Issue[]) {
    if (issue.number === FEATURE) issue.issueType = 'Feature';
    else {
      issue.issueType = 'User Story';
      issue.parent = {
        number: FEATURE,
        title: 'Account export',
        issueType: 'Feature',
        workItemState: 'Active',
        state: 'open',
      };
    }
  }
  system.store.world.setWorldBaseline(state);
  system.supervisor.events.enqueue({ goal: GOAL, kind: 'world', summary: 'news', dedupeKey: 'news' });
  system.supervisor.features.run();
  await system.supervisor.features.settled();
  assert.equal(system.store.features.isFeature(FEATURE), true);
  await system.supervisor.channel.listen();
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
}

function flag(args: readonly string[], name: string): string[] {
  const at = args.indexOf(name);
  if (at === -1) return [];
  const end = args.findIndex((a, i) => i > at && a.startsWith('--'));
  return args.slice(at + 1, end === -1 ? undefined : end);
}

function featureTurn(turns: FakeStreamChild[]): FakeStreamChild {
  const turn = turns.find((t) => t.writes[0]?.startsWith(`# Wake: feature #${FEATURE}`));
  assert.ok(turn, 'the feature had a turn');
  return turn;
}

async function withBench(sources: Partial<Config['sources']>, check: (b: Bench) => void): Promise<void> {
  const b = bench(sources);
  try {
    await featureAndGoalWake(b.system);
    assert.equal(b.turns.length, 2, 'the goal and its feature each had a turn');
    check(b);
  } finally {
    await b.system.supervisor.channel.close();
    b.system.store.close();
  }
}

test('a feature supervisor reaches a project source only through a tool listed in sources.tools', async () => {
  await withBench({ mcpConfig: 'sources.mcp.json', tools: TOOLS }, ({ system, turns }) => {
    const feature = featureTurn(turns);
    const goal = turns.find((t) => t !== feature)!;

    const configs = flag(feature.args, '--mcp-config');
    assert.equal(configs.length, 2, 'its own channel and the project’s servers');
    assert.equal(configs[1], join(system.config.repoRoot, 'sources.mcp.json'));
    assert.ok(feature.args.includes('--strict-mcp-config'));
    assert.deepEqual(flag(feature.args, '--permission-mode'), ['dontAsk'], 'an unlisted tool is refused, not asked');
    const allowed = flag(feature.args, '--allowedTools')[0]!.split(',');
    assert.deepEqual(
      allowed.filter((t) => !t.startsWith('mcp__lubbdubb__')),
      ['Read', 'Grep', 'Glob', 'Skill', ...TOOLS],
      'exactly the listed tools, never a whole server',
    );
    assert.match(feature.writes[0]!, /## Sources you may read/);
    assert.match(feature.writes[0]!, /`mcp__crm__search`, `mcp__logs__query`/);
    assert.match(feature.writes[0]!, /`lubbdubb-signals` skill/);

    assert.equal(flag(goal.args, '--mcp-config').length, 1, 'a goal supervisor gets no project server');
    assert.ok(!goal.args.includes('--permission-mode'));
    assert.ok(!flag(goal.args, '--allowedTools')[0]!.includes('mcp__crm'));
    assert.doesNotMatch(goal.writes[0]!, /Sources you may read/);
  });
});

test('with no sources file or no listed tool the feature turn is as it was', async () => {
  for (const sources of [{ tools: TOOLS }, { mcpConfig: 'sources.mcp.json' }]) {
    await withBench(sources, ({ turns }) => {
      const feature = featureTurn(turns);
      assert.equal(flag(feature.args, '--mcp-config').length, 1);
      assert.ok(!feature.args.includes('--permission-mode'));
      assert.ok(
        flag(feature.args, '--allowedTools')[0]!
          .split(',')
          .every((t) => !/^mcp__(crm|logs)__/.test(t)),
      );
      assert.doesNotMatch(feature.writes[0]!, /Sources you may read/);
    });
  }
});

test('a sources file that names LubbDubb’s own server fails the feature turn', async () => {
  const b = bench({ mcpConfig: 'sources.mcp.json', tools: TOOLS });
  writeFileSync(join(b.system.config.repoRoot, 'sources.mcp.json'), JSON.stringify({ mcpServers: { lubbdubb: {} } }));
  try {
    await featureAndGoalWake(b.system);
    assert.equal(b.turns.length, 1, 'only the goal’s turn launched');
    const errors = b.system.store.supervisor
      .listFeed({ limit: 20, goal: FEATURE })
      .filter((r) => r.kind === 'error')
      .map((r) => r.text);
    assert.ok(errors.some((e) => /LubbDubb's own channel/.test(e)));
  } finally {
    await b.system.supervisor.channel.close();
    b.system.store.close();
  }
});

test('sources.tools names single MCP tools, each once, none on LubbDubb’s channel', () => {
  const load = (tools: unknown) =>
    loadConfig({ dbPath: ':memory:', sources: { mcpConfig: 'x.json', tools } as Config['sources'] });
  assert.deepEqual(load(['mcp__crm__search', 'mcp__my_crm__get_record']).sources.tools, [
    'mcp__crm__search',
    'mcp__my_crm__get_record',
  ]);
  for (const bad of [['mcp__crm'], ['mcp__crm__*'], ['Bash'], ['mcp__lubbdubb__hold'], TOOLS.concat(TOOLS[0]!), 'x'])
    assert.throws(() => load(bad), /sources\.tools/, JSON.stringify(bad));
});

test('the sources section is in the feature wake message only when sources are shared', () => {
  const base = {
    feature: FEATURE,
    issue: null,
    goals: [],
    questions: [],
    events: [],
    cards: [],
    timers: [],
    notes: '',
    renewed: false,
  };
  const without = renderFeatureWakeMessage({ ...base, sources: null });
  assert.doesNotMatch(without, /Sources you may read/);
  const withSources = renderFeatureWakeMessage({ ...base, sources: { tools: TOOLS, skill: 'our-signals' } });
  assert.match(withSources, /## Sources you may read/);
  assert.match(withSources, /`our-signals` skill/);
  assert.match(withSources, /Never copy a person’s details/);
  assert.match(withSources, /names the source and the record you read/);
  assert.ok(withSources.indexOf('Sources you may read') < withSources.indexOf('Answer each open question'));
});
