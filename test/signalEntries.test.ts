import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import { EXTENSION_SLOTS } from '../src/extensions/slots.js';
import { loadExtensions } from '../src/extensions/load.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { parseSignals } from '../src/signals/answer.js';
import type { RefreshInput, SignalsBrain } from '../src/signals/brain.js';
import { projectSignalLines } from '../src/signals/message.js';
import { reviewSignalsNoteFor } from '../src/signals/review.js';
import type { TurnOutcome } from '../src/supervisor/brain.js';
import type { Issue, SignalEntry } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { gitRepo } from './support/gitRepo.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/20-signals.md#who-it-wakes

const FRESH = { minFreshMinutes: 15, maxFreshMinutes: 10_080 };
const FEATURE = 50;
const LONE = 60;
const MODULE = -1;

const EXTENSION =
  "export default { apiVersion: 1, name: 'modules', slots: { moduleOf(input) { " +
  `return input.item.number === ${FEATURE} ? { module: 'billing', doc: 'docs/billing.md' } : { module: null }; } } };`;

test('an answer keeps well-formed entries, each scope once, cut and capped, and derives a missing headline', () => {
  const entries = [
    { feature: 50, summary: ' Exports slow ' },
    { module: 'billing', summary: 'Charges failing' },
    { summary: 'Q4: exports' },
    { feature: 50, summary: 'again' },
    { feature: 50, module: 'billing', summary: 'both' },
    { feature: -3, summary: 'bad number' },
    { feature: 70, summary: '' },
    { module: 'search', summary: 'x'.repeat(5_000) },
    'not an entry',
  ];
  const parsed = parseSignals(
    JSON.stringify({
      signals: [
        { name: 'live-bugs', summary: 'Two areas hurting', entries, freshForMinutes: 60 },
        { name: 'feature-usage', entries: [{ feature: 50, summary: 'Down 20%' }] },
        { name: 'goals', entries: [{ summary: 'Q4: exports' }] },
        { name: 'empty', entries: [{ feature: 1, summary: '' }] },
        {
          name: 'many',
          summary: 'm',
          entries: Array.from({ length: 55 }, (_, i) => ({ feature: i + 1, summary: 'v' })),
        },
      ],
    }),
    FRESH,
  );
  assert.ok(parsed.ok);
  const [bugs, usage, goals, many] = parsed.signals;
  assert.deepEqual(
    bugs!.entries!.map((e) => [e.feature, e.module, e.summary.length]),
    [
      [50, null, 'Exports slow'.length],
      [null, 'billing', 'Charges failing'.length],
      [null, null, 'Q4: exports'.length],
      [null, 'search', 2_000],
    ],
  );
  assert.equal(bugs!.summary, 'Two areas hurting');
  assert.equal(usage!.summary, 'Split by feature #50.');
  assert.equal(goals!.summary, 'Q4: exports');
  assert.equal(many!.entries!.length, 50);
  assert.ok(!parsed.signals.some((s) => s.name === 'empty'));
  assert.deepEqual(
    parsed.dropped.filter((d) => d.startsWith('live-bugs')),
    ['live-bugs: entry 4', 'live-bugs: entry 5', 'live-bugs: entry 6', 'live-bugs: entry 7', 'live-bugs: entry 9'],
  );
  assert.ok(parsed.dropped.includes('empty'));
  assert.equal(parsed.dropped.filter((d) => d.startsWith('many: entry')).length, 5);
});

class Refresher implements SignalsBrain {
  readonly calls: RefreshInput[] = [];
  answer: { name: string; summary?: string; entries?: unknown[]; freshForMinutes: number }[] = [];
  async refresh(input: RefreshInput): Promise<TurnOutcome> {
    this.calls.push(input);
    return { kind: 'ok', usage: null, text: JSON.stringify({ summary: 'Refreshed', signals: this.answer }) };
  }
}

interface Bench {
  system: System;
  refresher: Refresher;
  brain: ScriptedBrain;
}

async function build(withModules: boolean): Promise<Bench> {
  const repoRoot = gitRepo();
  writeFileSync(join(repoRoot, 'ext.mjs'), EXTENSION);
  mkdirSync(join(repoRoot, 'docs'), { recursive: true });
  writeFileSync(join(repoRoot, 'docs/billing.md'), '# Billing\n');
  const base = loadConfig({});
  const config = loadConfig({
    dbPath: ':memory:',
    repoRoot,
    extensions: withModules ? ['ext.mjs'] : [],
    supervisor: { ...base.supervisor, moduleExtension: withModules },
    priorities: { ...base.priorities, enabled: false },
    standup: { ...base.standup, enabled: false },
  } as Partial<Config>);
  const refresher = new Refresher();
  const brain = new ScriptedBrain();
  brain.set(async (_input, call) => void (await call('hold', { reason: 'nothing to do' })));
  const system = buildSystem(config, {
    extensions: await loadExtensions({ paths: config.extensions, book: EXTENSION_SLOTS }),
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    projectConfigFile: join(repoRoot, 'absent.json'),
    supervisorBrain: brain,
    signalsBrain: refresher,
    errorMirror: () => {},
  });
  return { system, refresher, brain };
}

/** Feature #50 (in module billing, where modules are on) and #60, each with a goal under it. */
async function placed(withModules = true): Promise<Bench> {
  const bench = await build(withModules);
  const { system } = bench;
  for (const n of [FEATURE, LONE]) system.connector.inject({ kind: 'new_issue', number: n, title: `Feature ${n}` });
  for (const n of [12, 14]) system.connector.inject({ kind: 'new_issue', number: n, title: `Story ${n}` });
  const state = await system.connector.getState();
  for (const issue of state.issues as Issue[]) {
    if (issue.number === FEATURE || issue.number === LONE) issue.issueType = 'Feature';
    else {
      issue.issueType = 'User Story';
      const parent = issue.number === 12 ? FEATURE : LONE;
      issue.parent = {
        number: parent,
        title: `F ${parent}`,
        issueType: 'Feature',
        workItemState: 'Active',
        state: 'open',
      };
    }
  }
  system.store.world.setWorldBaseline(state);
  for (const goal of [12, 14])
    system.supervisor.events.enqueue({ goal, kind: 'world', summary: 'news', dedupeKey: `news:${goal}` });
  system.supervisor.features.run();
  await system.supervisor.features.settled();
  system.supervisor.modules.run();
  await system.supervisor.modules.settled();
  return bench;
}

async function refresh(bench: Bench, entries: unknown[]): Promise<void> {
  bench.refresher.answer = [{ name: 'live-bugs', summary: 'Bugs by area', entries, freshForMinutes: 60 }];
  const started = bench.system.signals!.refreshNow();
  assert.ok(started.ok);
  await bench.system.signals!.settled();
}

function told(system: System, goal: number): string[] {
  return system.store.supervisor
    .undeliveredEvents(goal)
    .filter((e) => e.kind === 'source_changed')
    .map((e) => e.summary);
}

test('a refresh stores entries with their scope, and the next one replaces them', async () => {
  const bench = await placed();
  await refresh(bench, [{ feature: FEATURE, summary: 'Export timeout' }, { summary: 'Everyone: none' }]);
  const [signal] = bench.system.store.signals.listSignals();
  assert.deepEqual(signal?.entries, [
    { feature: FEATURE, module: null, summary: 'Export timeout' },
    { feature: null, module: null, summary: 'Everyone: none' },
  ] satisfies SignalEntry[]);
  await refresh(bench, [{ module: 'billing', summary: 'Charges' }]);
  assert.deepEqual(bench.system.store.signals.listSignals()[0]?.entries, [
    { feature: null, module: 'billing', summary: 'Charges' },
  ]);
});

test('a changed entry wakes its owner once; an unchanged or removed one wakes no one', async () => {
  const bench = await placed();
  const { system } = bench;
  const entries = [
    { feature: FEATURE, summary: 'Export timeout: 12 customers' },
    { module: 'billing', summary: 'Charges failing' },
    { summary: 'Q4: exports' },
    { feature: 999, summary: 'nobody owns this' },
  ];
  await refresh(bench, entries);
  assert.deepEqual(told(system, FEATURE), ['live-bugs (feature #50): Export timeout: 12 customers']);
  assert.deepEqual(told(system, MODULE), [
    'live-bugs (module billing): Charges failing',
    'live-bugs (everyone): Q4: exports',
  ]);
  assert.deepEqual(told(system, LONE), [], 'with a live module, an unscoped entry wakes modules, not features');
  assert.equal(system.store.supervisor.get(999), null);

  await refresh(bench, entries);
  assert.equal(told(system, FEATURE).length, 1);
  assert.equal(told(system, MODULE).length, 2);

  await refresh(bench, [{ feature: FEATURE, summary: 'Export timeout: 15 customers' }]);
  assert.deepEqual(told(system, FEATURE).slice(1), ['live-bugs (feature #50): Export timeout: 15 customers']);
  assert.equal(told(system, MODULE).length, 2, 'the removed entries wake no one');
});

test('with no live module supervisor, an unscoped entry wakes every live feature supervisor', async () => {
  const bench = await placed(false);
  await refresh(bench, [{ summary: 'Q4: exports' }, { module: 'billing', summary: 'no module lives' }]);
  assert.deepEqual(told(bench.system, FEATURE), ['live-bugs (everyone): Q4: exports']);
  assert.deepEqual(told(bench.system, LONE), ['live-bugs (everyone): Q4: exports']);
});

test('the owner is woken with the headline and told to query the source for the rest', async () => {
  const bench = await placed();
  await refresh(bench, [{ feature: FEATURE, summary: 'Export timeout' }]);
  for (let i = 0; i < 8 && bench.system.store.supervisor.goalsWithUndeliveredEvents().length > 0; i++) {
    bench.system.supervisor.desk.run();
    await bench.system.supervisor.desk.settled();
  }
  const turn = bench.brain.turns.filter((t) => t.goal === FEATURE).find((t) => t.message.includes('[source_changed]'));
  assert.ok(turn);
  assert.match(turn.message, /live-bugs \(feature #50\): Export timeout/);
  assert.match(turn.message, /## A source changed/);
  assert.match(turn.message, /only the headline/);
});

test('a live feature or module supervisor is a consumer: a stale signal is refreshed with no ranking or standup due', async () => {
  const bench = await placed();
  bench.system.signals!.run();
  await bench.system.signals!.settled();
  assert.equal(bench.refresher.calls.length, 1);
  assert.match(bench.refresher.calls[0]!.message, /a feature or module supervisor watches the sources/);
  assert.match(bench.refresher.calls[0]!.message, /give that signal `entries`/);
  const owners = bench.refresher.calls[0]!.message.split('## Who an entry can name')[1] ?? '';
  assert.match(owners, new RegExp(`- feature ${FEATURE}\\b`));
  assert.match(owners, new RegExp(`- feature ${LONE}\\b`));
  assert.match(owners, /- module `billing`/);
});

test('the ranking and standup section carries headlines and what concerns everyone, never a scoped entry', () => {
  const lines = projectSignalLines(
    [
      {
        name: 'live-bugs',
        summary: 'Bugs by area',
        entries: [
          { feature: 50, module: null, summary: 'Export timeout' },
          { feature: null, module: null, summary: 'Login slow for all' },
        ],
        fetchedAt: '2026-12-01T00:00:00.000Z',
        freshUntil: '2026-12-01T01:00:00.000Z',
        refreshId: 'r',
      },
    ],
    new Date('2026-12-01T00:30:00.000Z'),
    '',
  ).join('\n');
  assert.match(lines, /Bugs by area/);
  assert.match(lines, /Login slow for all/);
  assert.doesNotMatch(lines, /Export timeout/);
});

test('a pull request’s reviewers are handed its feature’s and module’s entries and unscoped ones, never another owner’s', async () => {
  const bench = await placed();
  const { system } = bench;
  await refresh(bench, [
    { feature: FEATURE, summary: 'Export timeout: 12 customers' },
    { feature: LONE, summary: 'Search unused' },
    { module: 'billing', summary: 'Charges failing' },
    { module: 'search', summary: 'Index stale' },
    { summary: 'Q4: exports' },
  ]);
  const runsBefore = bench.refresher.calls.length;
  const note = reviewSignalsNoteFor(system.supervisor.deps);
  const now = new Date().toISOString();
  const review = note(12, 'review', now);
  assert.match(review, /## What the project’s signals say about this work/);
  assert.match(review, /feature #50\*\*: Export timeout/);
  assert.match(review, /module billing\*\*: Charges failing/);
  assert.match(review, /everyone\*\*: Q4: exports/);
  assert.doesNotMatch(review, /Search unused|Index stale/);
  assert.match(review, /posted on the pull request/);
  assert.match(note(12, 'description', now), /`gap` tagged `reach` or `missing`/);

  const lone = note(14, 'review', now);
  assert.match(lone, /Search unused/);
  assert.doesNotMatch(lone, /Export timeout|Charges failing|Index stale/);

  const unplaced = note(999, 'review', now);
  assert.match(unplaced, /Q4: exports/);
  assert.doesNotMatch(unplaced, /Export timeout|Search unused|Charges failing|Index stale/);

  const later = new Date(Date.now() + 2 * 3_600_000).toISOString();
  assert.match(note(12, 'review', later), /\*\*stale\*\*/);
  assert.equal(bench.refresher.calls.length, runsBefore, 'review never starts a refresh');
});

test('with signals off, or nothing stored that applies, the reviewers are handed nothing', async () => {
  const bench = await placed();
  const { system } = bench;
  const deps = system.supervisor.deps;
  const now = new Date().toISOString();
  assert.equal(reviewSignalsNoteFor(deps)(12, 'review', now), '');
  await refresh(bench, [{ feature: LONE, summary: 'Search unused' }]);
  assert.equal(reviewSignalsNoteFor(deps)(12, 'review', now), '');
  await refresh(bench, [{ summary: 'Q4: exports' }]);
  const off = { ...deps, config: { ...deps.config, signals: { ...deps.config.signals, enabled: false } } };
  assert.equal(reviewSignalsNoteFor(off)(12, 'description', now), '');
});
