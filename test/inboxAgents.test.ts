import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { InboxBrain } from '../src/inbox/runner.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { planOrigin } from '../src/plans/planning.js';
import { buildApp } from '../src/server/app.js';
import type { Issue } from '../src/types.js';
import type { LaterMatchesPayload } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';
import { failAppraisalOpen } from './support/plans.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/16-inbox.md#checking-what-it-found, docs/spec/16-inbox.md#coming-back

const RAW = 'Call with Priya. Off the record: the Hartley account may churn. Keep the blank columns. Ship CSV first.';

const SORTED = JSON.stringify({
  items: [
    { kind: 'decision', title: 'Keep blank columns', quote: 'Keep the blank columns.', home: 1, why: 'export' },
    { kind: 'decision', title: 'CSV before PDF', quote: 'Ship CSV first.', home: 2, why: 'export' },
  ],
});

const brain: InboxBrain = {
  sort: () => Promise.resolve({ kind: 'ok', usage: null, text: SORTED }),
  judge: () => Promise.resolve({ kind: 'ok', usage: null, text: '{"related":[]}' }),
};

function build(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-inbox-agents-'));
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      repoRoot: dir,
      discussionsDir: join(dir, 'vault'),
      heartbeatIntervalMs: 999_999,
      maxConcurrentAgents: 3,
    }),
    {
      gitObserver: new FakeGitObserver(),
      worktrees: new FakeWorktreeManager(),
      errorMirror: () => {},
      inboxBrain: brain,
    },
  );
  const issues: Issue[] = [];
  for (const [number, title] of [
    [1, 'Export to CSV'],
    [2, 'Export to PDF'],
  ] as const) {
    system.connector.inject({ kind: 'new_issue', number, title, body: 'Please.' });
    failAppraisalOpen(system.store, number);
    issues.push({ id: `i${number}`, number, title, body: 'Please.', labels: [], state: 'open', linkedPrNumber: null });
  }
  system.store.world.setWorldBaseline({ takenAt: '2026-12-03T09:00:00.000Z', pullRequests: [], issues });
  return system;
}

function plannerPrompt(system: System, issue: number): string {
  const task = system.store.tasks.listTasks().find((t) => t.originRef === planOrigin(issue));
  assert.ok(task, `the planner for #${issue} was dispatched`);
  return system.store.tasks.getTask(task.id)?.prompt ?? '';
}

test('the raw drop never reaches a worker: only an accepted entry does, and only once shared', async () => {
  const system = build();
  const { app } = await buildApp(system);
  try {
    const saved = await app.inject({ method: 'POST', url: '/api/inbox', payload: { text: RAW, from: 'Priya' } });
    assert.equal(saved.statusCode, 200, saved.body);
    await system.inboxSorter!.settled();
    const drop = system.inbox.list()[0]!;
    assert.equal(drop.items.length, 2);
    for (const [item, home] of [
      [drop.items[0]!, 1],
      [drop.items[1]!, 2],
    ] as const) {
      const accepted = await app.inject({
        method: 'POST',
        url: `/api/inbox/${drop.id}/items/${item.id}`,
        payload: { action: 'accept', home },
      });
      assert.equal(accepted.statusCode, 200, accepted.body);
    }
    const entry = system.discussions.read(1)!.entries.find((e) => e.private)!;
    const shared = await app.inject({ method: 'POST', url: `/api/discussions/1/entries/${entry.id}/share` });
    assert.equal(shared.statusCode, 200, shared.body);

    await system.harness.runCycle('manual');
    const one = plannerPrompt(system, 1);
    const two = plannerPrompt(system, 2);
    assert.match(one, /Keep blank columns/, 'the shared entry is handed over');
    assert.doesNotMatch(two, /CSV before PDF/, 'the entry not yet shared is not');
    for (const task of system.store.tasks.listTasks()) {
      const prompt = system.store.tasks.getTask(task.id)?.prompt ?? '';
      assert.doesNotMatch(prompt, /Hartley/, `the raw drop is not in ${task.originRef}`);
      assert.ok(!prompt.includes(RAW));
    }
  } finally {
    await app.close();
    system.store.close();
  }
});

test('a parked item offered as related to a goal neither holds it nor asks anything', async () => {
  const system = build();
  const { app } = await buildApp(system);
  try {
    const parked = system.inbox.park({ kind: 'work', title: 'Export CSV quirks', body: '', from: null, about: 1 });
    const related = (await app.inject({ method: 'GET', url: '/api/inbox/related/1' })).json() as LaterMatchesPayload;
    assert.deepEqual(
      related.matches.map((m) => m.item.id),
      [parked.id],
      'the goal is offered the item',
    );

    await system.harness.runCycle('manual');
    plannerPrompt(system, 1);
    assert.notEqual(system.harness.upcoming?.items.find((i) => i.origin === planOrigin(1))?.status, 'questions');
    assert.deepEqual(system.store.escalations.listOpenEscalations(), [], 'no ask is raised for it');
    assert.equal(system.listener.view(() => true).queued, 0, 'and nothing is sent to a chat');
  } finally {
    await app.close();
    system.store.close();
  }
});
