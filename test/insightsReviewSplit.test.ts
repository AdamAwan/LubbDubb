import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildReviewSplit } from '../src/insights/reviewSplit.js';
import type { LabelUse, PrThreadLabel } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';
import { buildSystem } from './support/system.js';

// → docs/spec/25-insights.md#people-and-bots

const DAY = 24 * 3_600_000;
const NOW = Date.parse('2026-12-09T12:00:00Z');

function thread(id: string, author: string, isBot: boolean, daysAgo: number): PrThreadLabel {
  return {
    prNumber: 7,
    threadId: id,
    aboutComment: false,
    changedCode: true,
    resolved: false,
    path: null,
    author,
    authorIsBot: isBot,
    pointed: null,
    agentId: 'a',
    taskId: 't',
    answeredAt: new Date(NOW - daysAgo * DAY).toISOString(),
  };
}

function use(question: LabelUse['question'], id: string, label: string): LabelUse {
  return {
    question,
    label,
    line: 'x',
    goal: null,
    subject: `thread:7:${id}`,
    at: new Date(NOW).toISOString(),
    by: 'agent a',
  };
}

test('review comments are counted for people and bots apart over the fortnight, against the one before', () => {
  const split = buildReviewSplit({
    now: NOW,
    botAuthors: [],
    threadLabels: [
      thread('p1', 'ann', false, 1),
      thread('p2', 'ann', false, 2),
      thread('p3', 'bob', false, 3),
      thread('p4', 'bob', false, 20),
      thread('b1', 'review-bot', true, 1),
      thread('b2', 'review-bot', true, 2),
      thread('b3', 'review-bot', true, 3),
      thread('b4', 'review-bot', true, 4),
      thread('b5', 'review-bot', true, 16),
      thread('u1', 'ann', false, 1),
    ],
    labelUses: [
      use('review_comment', 'p1', 'naming'),
      use('review_comment', 'p2', 'style'),
      use('review_comment', 'p3', 'bug'),
      use('review_comment', 'p4', 'naming'),
      use('review_comment', 'b1', 'bug'),
      use('source', 'b1', 'module-doc'),
      use('review_comment', 'b2', 'tests'),
      use('source', 'b2', 'test'),
      use('review_comment', 'b3', 'bug'),
      use('source', 'b3', 'nowhere'),
      use('review_comment', 'b4', 'bug'),
      use('review_comment', 'b5', 'bug'),
      use('source', 'b5', 'plan'),
    ],
  });
  assert.deepEqual(
    { total: split.people.total, picky: split.people.picky, before: split.people.before },
    { total: 3, picky: 2, before: { total: 1, picky: 1 } },
    'an unlabelled thread is not counted',
  );
  assert.deepEqual(
    { total: split.bots.total, known: split.bots.known, before: split.bots.before },
    { total: 4, known: 2, before: { total: 1, known: 1 } },
    'nowhere and no source are not known',
  );
  assert.deepEqual(split.bots.labels, [
    { label: 'bug', count: 3 },
    { label: 'tests', count: 1 },
  ]);
  assert.deepEqual(
    split.bots.sources.map((s) => s.label),
    ['module-doc', 'test'],
  );
});

test('a reply to a review thread may say where the agent could have known, checked against the source list', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-src-'));
  const system = buildSystem(
    loadConfig({
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: 'Address review comments on PR #42',
    prompt: 'answer them',
    branch: 'feature/x',
    originRef: 'pr:42:comments',
    originTitle: 'A pull request',
  });
  const agent = system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
  const session = system.mcp.session(agent.id)!;
  const call = async (args: Record<string, unknown>) =>
    (await session.call('reply_to_review', args)) as { content: { text: string }[]; isError?: boolean };
  const base = { body: 'Fixed.', about_comment: false, changed_code: true };

  const wrong = await call({ ...base, thread: 'c-1', kind: { label: 'bug', line: 'off by one', source: 'gossip' } });
  assert.equal(wrong.isError, true);
  assert.match(wrong.content[0]!.text, /"gossip" is not a source/);
  assert.equal(system.store.labels.useOf('review_comment', 'thread:42:c-1'), null, 'a refused source labels nothing');

  const done = await call({ ...base, thread: 'c-2', kind: { label: 'bug', line: 'off by one', source: 'test' } });
  assert.equal(done.isError === true, false, done.content[0]?.text);
  assert.equal(system.store.labels.useOf('source', 'thread:42:c-2')?.label, 'test');
  system.store.close();
});
