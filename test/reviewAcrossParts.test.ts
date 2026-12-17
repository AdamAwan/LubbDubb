import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleRequest, type McpTool, type ToolCallResult } from '../src/mcp/protocol.js';
import { briefLines, goalBrief } from '../src/supervisor/goalBrief.js';
import { buildSupervisorTools } from '../src/supervisor/tools.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/review-across-parts.md

const GOAL = 960;

function supervised(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-review-round-'));
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      auth: { enabled: false } as never,
    }),
    { worktrees: new FakeWorktreeManager(), projectConfigFile: join(dir, 'absent.json'), errorMirror: () => {} },
  );
  system.runtimeControl.apply({ cap: 4 });
  system.connector.inject({ kind: 'new_issue', number: GOAL, title: 'Two-part goal' });
  return system;
}

function openPr(system: System, number: number, part: string): void {
  system.connector.inject({ kind: 'new_pr', number, title: `Part ${part}`, branch: `issue/${GOAL}/${part}` });
}

function comment(system: System, prNumber: number, body: string): void {
  system.connector.inject({ kind: 'pr_comment', prNumber, author: 'reviewer', body });
}

async function call(system: System, name: string, args: Record<string, unknown>): Promise<ToolCallResult> {
  const tools: McpTool[] = buildSupervisorTools(system.supervisor.deps, { goal: GOAL, wakeId: 't' });
  const answer = await handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    tools,
  );
  return answer?.result as ToolCallResult;
}

const textOf = (r: ToolCallResult) => r.content.map((c) => ('text' in c ? c.text : '')).join('');
const reviewMoves = (system: System) =>
  system.supervisor.deps.menu.menuFor(GOAL).filter((m) => m.rule === 'pr-review-comment');
const reviewTasks = (system: System) => system.store.tasks.listTasks().filter((t) => t.rule === 'pr-review-comment');

async function twoPartsReviewed(): Promise<System> {
  const system = supervised();
  openPr(system, 61, 'api');
  openPr(system, 62, 'ui');
  comment(system, 61, 'Call it fetchWidgets, not getWidgets.');
  comment(system, 62, 'This calls getWidgets — rename to match?');
  await system.harness.runCycle('manual');
  return system;
}

test('with two open pull requests, every review move is held until decisions cover the threads', async () => {
  const system = await twoPartsReviewed();
  const moves = reviewMoves(system);
  assert.equal(moves.length, 2, JSON.stringify(system.supervisor.deps.menu.menuFor(GOAL)));
  assert.ok(moves.every((m) => m.held === 'review'));
  for (const m of moves)
    assert.equal((await call(system, 'menu_pick', { key: m.key, reason: 'answer it' })).isError, undefined);
  await system.harness.runCycle('manual');
  assert.equal(reviewTasks(system).length, 0, 'a picked move held for review decisions is not dispatched');
  assert.match(
    briefLines(GOAL, goalBrief(system.store, GOAL)).join('\n'),
    /2 unhandled thread\(s\) across #61, #62, not covered[\s\S]*review_decide/,
  );
  system.store.close();
});

test('once decided, the picked moves run and each worker is given the decisions', async () => {
  const system = await twoPartsReviewed();
  for (const m of reviewMoves(system)) await call(system, 'menu_pick', { key: m.key, reason: 'answer it' });
  const decided = await call(system, 'review_decide', {
    decisions: 'Rename to fetchWidgets on both: #61 renames the function, #62 renames its call.',
    reason: 'one name across the parts',
  });
  assert.equal(decided.isError, undefined, textOf(decided));
  await system.harness.runCycle('manual');
  const tasks = reviewTasks(system);
  assert.equal(tasks.length, 2);
  for (const t of tasks) {
    const prompt = system.store.tasks.getTask(t.id)!.prompt;
    assert.match(prompt, /## The goal's review decisions[\s\S]*Rename to fetchWidgets on both/);
    assert.match(prompt, /leave it unanswered/);
  }
  assert.match(briefLines(GOAL, goalBrief(system.store, GOAL)).join('\n'), /covered by your review decisions/);
  system.store.close();
});

test('a new thread opens a new round and holds the moves again', async () => {
  const system = await twoPartsReviewed();
  await call(system, 'review_decide', { decisions: 'Rename to fetchWidgets.', reason: 'one name' });
  await system.harness.runCycle('manual');
  assert.ok(reviewMoves(system).every((m) => m.held === undefined));
  comment(system, 61, 'Also add a test for the empty list.');
  await system.harness.runCycle('manual');
  assert.ok(reviewMoves(system).every((m) => m.held === 'review'));
  system.store.close();
});

test('a ruling that waits on a card is set aside once the card is answered, and the moves are held again', async () => {
  const system = await twoPartsReviewed();
  const card = system.store.escalations.createEscalation({
    type: 'answer_question',
    prompt: 'Rename now or after the release?',
    context: { originRef: `issue:${GOAL}` },
    agentId: null,
    taskId: null,
  });
  await call(system, 'review_decide', {
    decisions: `Fixes are not started until the operator answers card ${card.id}.`,
    reason: 'waits on the operator',
  });
  await system.harness.runCycle('manual');
  assert.ok(
    reviewMoves(system).every((m) => m.held === undefined),
    'covered while the card is open',
  );
  await new Promise((r) => setTimeout(r, 5));
  system.store.escalations.answerEscalation(card.id, 'Now');
  await system.harness.runCycle('manual');
  assert.ok(
    reviewMoves(system).every((m) => m.held === 'review'),
    'the stale ruling no longer covers the round',
  );
  assert.match(briefLines(GOAL, goalBrief(system.store, GOAL)).join('\n'), /not covered[\s\S]*review_decide/);
  await call(system, 'review_decide', { decisions: 'Rename now, on both.', reason: 'the operator answered' });
  await system.harness.runCycle('manual');
  assert.ok(reviewMoves(system).every((m) => m.held === undefined));
  system.store.close();
});

test('a goal with one open pull request has no round: its review is not held, and review_decide is refused', async () => {
  const system = supervised();
  openPr(system, 63, 'only');
  comment(system, 63, 'Typo in the docstring.');
  await system.harness.runCycle('manual');
  const moves = reviewMoves(system);
  assert.equal(moves.length, 1);
  assert.equal(moves[0]!.held, undefined);
  const refused = await call(system, 'review_decide', { decisions: 'x', reason: 'y' });
  assert.equal(refused.isError, true);
  assert.match(textOf(refused), /no review round/);
  system.store.close();
});
