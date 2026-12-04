import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import { rankByPriorityOverride } from '../src/dispatcher/priorityOverride.js';
import type { DispatchRuleId } from '../src/dispatcher/rules.js';
import { askQueue } from '../src/server/askReads.js';
import { buildApp } from '../src/server/app.js';
import { parseRanking } from '../src/priorities/answer.js';
import type { PrioritiesBrain, RankInput } from '../src/priorities/brain.js';
import type { TurnOutcome } from '../src/supervisor/brain.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';
import { workedAsOnePart } from './support/plans.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/14-priorities.md

const item = (origin: string, rule: DispatchRuleId) => ({ origin, rule });

test('the order: manual jobs, then the ranking, then flagged goals, overrides and pipeline order', () => {
  const ranked = rankByPriorityOverride(
    [
      item('issue:1', 'plan-part'),
      item('issue:2', 'plan-part'),
      item('issue:3', 'plan-part'),
      item('issue:4', 'plan-part'),
      item('job:1', 'manual-job'),
    ],
    new Map([['issue:2', 0]]),
    (o) => o === 'issue:1',
    (o) => ({ 'issue:4': 0, 'issue:3': 1 })[o],
  );
  assert.deepEqual(
    ranked.map((r) => r.origin),
    ['job:1', 'issue:4', 'issue:3', 'issue:1', 'issue:2'],
  );
});

test('no ranking leaves the old order exactly', () => {
  const items = [item('issue:1', 'plan-part'), item('issue:2', 'plan-part'), item('job:1', 'manual-job')];
  assert.deepEqual(
    rankByPriorityOverride(items, new Map([['issue:2', 0]]), () => false).map((r) => r.origin),
    ['job:1', 'issue:2', 'issue:1'],
  );
});

test('an answer keeps only origins it was shown, each once, with a reason', () => {
  const shown = new Set(['a', 'b', 'c']);
  const parsed = parseRanking(
    'Thinking...\n```json\n{"summary":"Finish first","order":[{"origin":"b","reason":"last part"},{"origin":"x","reason":"?"},{"origin":"b","reason":"again"},{"origin":"c","reason":""},{"origin":"a","reason":"new"}]}\n```',
    shown,
  );
  assert.ok(parsed.ok);
  assert.equal(parsed.summary, 'Finish first');
  assert.deepEqual(parsed.entries, [
    { origin: 'b', rank: 0, reason: 'last part' },
    { origin: 'a', rank: 1, reason: 'new' },
  ]);
  assert.deepEqual(parsed.dropped, ['x', 'b', 'c']);
});

test('a bare JSON answer is read, and one that places nothing fails', () => {
  const shown = new Set(['a']);
  assert.ok(parseRanking('Order: {"order":[{"origin":"a","reason":"r"}]}', shown).ok);
  assert.equal(parseRanking('no json here', shown).ok, false);
  assert.equal(parseRanking('{"order":[{"origin":"z","reason":"r"}]}', shown).ok, false);
});

class ScriptedRanker implements PrioritiesBrain {
  readonly calls: RankInput[] = [];
  constructor(private readonly answer: (input: RankInput) => TurnOutcome) {}
  async rank(input: RankInput): Promise<TurnOutcome> {
    this.calls.push(input);
    return this.answer(input);
  }
}

function originsIn(message: string): string[] {
  const queue = message.split('## Running now')[0]!;
  return [...queue.matchAll(/^\d+\. `([^`]+)`/gm)].map((m) => m[1]!);
}

function reversing(input: RankInput): TurnOutcome {
  const order = originsIn(input.message)
    .reverse()
    .map((origin) => ({ origin, reason: `because ${origin}` }));
  return { kind: 'ok', usage: null, text: JSON.stringify({ summary: 'Reversed', order }) };
}

function fleet(brain: PrioritiesBrain, overrides: Partial<Config> = {}): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-priorities-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      auth: { enabled: false } as never,
      maxConcurrentAgents: 1,
      ...overrides,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {}, prioritiesBrain: brain },
  );
}

async function threeParts(system: System): Promise<void> {
  for (const n of [701, 702, 703]) {
    system.connector.inject({ kind: 'new_issue', number: n, title: `Bug ${n}` });
    workedAsOnePart(system.store, n);
  }
  await system.harness.runCycle('manual');
  await system.priorities!.settled();
}

const waiting = (system: System) =>
  (system.harness.upcoming?.items ?? []).filter((i) => i.status === 'waiting').map((i) => i.origin);

test('work waiting for a slot is ranked, and the next cycle uses the order and ships its reasons', async () => {
  const brain = new ScriptedRanker(reversing);
  const system = fleet(brain);
  await threeParts(system);

  assert.equal(brain.calls.length, 1, 'one ranking turn for the contention');
  const shown = originsIn(brain.calls[0]!.message);
  assert.equal(shown.length, 2, `the two that did not get the slot are shown: ${brain.calls[0]!.message}`);
  assert.deepEqual(waiting(system), shown);

  const ranking = system.store.rankings.currentRanking();
  assert.equal(ranking?.status, 'ok');
  assert.deepEqual(
    ranking?.entries.map((e) => e.origin),
    [...shown].reverse(),
  );

  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.deepEqual(waiting(system), [...shown].reverse(), 'the queue follows the ranking');
  const top = system.harness.upcoming!.items.find((i) => i.origin === shown[1]);
  assert.deepEqual(top?.ranked, { rank: 0, reason: `because ${shown[1]}` });
  assert.equal(brain.calls.length, 1, 'a ranking that covers the queue is reused');

  const feed = system.store.supervisor.listFeed({ limit: 10 }).filter((r) => r.goal === null);
  assert.deepEqual(
    feed.map((r) => r.kind),
    ['decided', 'woke'],
  );
});

test('a failed turn is recorded and leaves the pipeline order', async () => {
  const brain = new ScriptedRanker(() => ({ kind: 'ok', usage: null, text: 'I could not decide.' }));
  const system = fleet(brain);
  await threeParts(system);
  const before = waiting(system);

  assert.equal(system.store.rankings.currentRanking(), null);
  const [last] = system.store.rankings.listRankings(1);
  assert.equal(last?.status, 'failed');
  assert.match(last?.summary ?? '', /no JSON/);

  await system.harness.runCycle('manual');
  assert.deepEqual(waiting(system), before);
  assert.ok(system.harness.upcoming!.items.every((i) => i.ranked === undefined));
});

test('no contention, or priorities off, wakes nothing', async () => {
  const roomy = new ScriptedRanker(reversing);
  await threeParts(fleet(roomy, { maxConcurrentAgents: 5 }));
  assert.equal(roomy.calls.length, 0);

  const off = new ScriptedRanker(reversing);
  await threeParts(fleet(off, { priorities: { enabled: false } as never }));
  assert.equal(off.calls.length, 0);
});

test('the hourly budget holds further turns', async () => {
  const brain = new ScriptedRanker(() => ({ kind: 'failed', why: 'boom', usage: null }));
  const system = fleet(brain, { priorities: { wakesPerHour: 1 } as never });
  await threeParts(system);
  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.equal(brain.calls.length, 1);
  assert.ok(system.store.supervisor.listFeed({ limit: 10 }).some((r) => r.goal === null && r.kind === 'refused'));
});

test('GET /api/priorities answers the newest rankings with their entries', async () => {
  const brain = new ScriptedRanker(reversing);
  const system = fleet(brain);
  await threeParts(system);
  const { app } = await buildApp(system);
  const res = await app.inject({ method: 'GET', url: '/api/priorities?limit=5' });
  assert.equal(res.statusCode, 200);
  const body = res.json() as { rankings: { status: string; entries: unknown[] }[] };
  assert.equal(body.rankings[0]?.status, 'ok');
  assert.equal(body.rankings[0]?.entries.length, 2);
  assert.equal((await app.inject({ method: 'GET', url: '/api/priorities?limit=0' })).statusCode, 400);
  await app.close();
});

test('the turn may reach only the MCP servers in the file the operator named', async () => {
  const { readingTurnArgs: prioritiesArgs } = await import('../src/agents/readingTurn.js');
  const { writeFileSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-priorities-mcp-'));
  writeFileSync(join(dir, 'lead.mcp.json'), JSON.stringify({ mcpServers: { insights: {}, logs: {} } }));
  const base = { cwd: dir, systemPrompt: () => 'p' };
  const policy = (mcpConfig: string) => () => ({ model: 'sonnet', effort: 'medium', mcpConfig });

  const none = prioritiesArgs({ ...base, policy: policy('') });
  assert.ok(none.includes('--strict-mcp-config'));
  assert.ok(!none.includes('--mcp-config'));
  assert.equal(none[none.indexOf('--allowedTools') + 1], 'Read,Grep,Glob,Skill');

  const named = prioritiesArgs({ ...base, policy: policy('lead.mcp.json') });
  assert.equal(named[named.indexOf('--mcp-config') + 1], join(dir, 'lead.mcp.json'));
  assert.equal(named[named.indexOf('--allowedTools') + 1], 'Read,Grep,Glob,Skill,mcp__insights,mcp__logs');
  assert.ok(named.includes('--strict-mcp-config'));
  assert.equal(named[named.indexOf('--disallowedTools') + 1], 'Bash,Edit,Write,NotebookEdit');
});

test('turning priorities off ignores a ranking already stored', async () => {
  const brain = new ScriptedRanker(reversing);
  const system = fleet(brain);
  await threeParts(system);
  const ranked = waiting(system);
  await system.harness.runCycle('manual');
  assert.notDeepEqual(waiting(system), ranked, 'the ranking applies while on');

  system.config.priorities.enabled = false;
  await system.harness.runCycle('manual');
  assert.deepEqual(waiting(system), ranked, 'off, the pipeline order is back');
  assert.ok(system.harness.upcoming!.items.every((i) => i.ranked === undefined));
});

test('a new operator flag re-ranks the queue at once', async () => {
  const brain = new ScriptedRanker(reversing);
  const system = fleet(brain);
  await threeParts(system);
  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.equal(brain.calls.length, 1);

  system.store.priority.setGoalPriority('issue:703', true);
  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.equal(brain.calls.length, 2);
  assert.match(brain.calls[1]!.message, /changed their priority flags/);
  assert.match(brain.calls[1]!.message, /flagged its goal a priority/);
});

test('retention keeps the current ranking, however old', async () => {
  const brain = new ScriptedRanker(reversing);
  const system = fleet(brain);
  await threeParts(system);
  const current = system.store.rankings.currentRanking();
  assert.ok(current);
  system.store.rankings.deleteRankingsBefore('2999-01-01T00:00:00.000Z');
  assert.equal(system.store.rankings.currentRanking()?.id, current.id);
  assert.equal(system.store.rankings.currentRanking()?.entries.length, 2);
});

function seedSignal(system: System, name: string, summary: string, minutes: number): void {
  system.store.signals.startRefresh(`seed-${name}`);
  system.store.signals.endRefresh(`seed-${name}`, {
    status: 'ok',
    summary: 'seeded',
    costUsd: null,
    signals: [{ name, summary, freshForMinutes: minutes }],
  });
}

const signalsSection = (message: string) => message.split('## Project signals')[1] ?? '';

test('the queue arrives with the stored signals, stale ones marked, and ranks without waiting for a refresh', async () => {
  const brain = new ScriptedRanker(reversing);
  const system = fleet(brain);
  seedSignal(system, 'company-goals', 'Q4: exports first', 1_440);
  seedSignal(system, 'live-bugs', 'Export timeout hits 12 customers', -60);
  await threeParts(system);

  assert.equal(brain.calls.length, 1, 'a stale signal does not hold the ranking');
  const section = signalsSection(brain.calls[0]!.message);
  assert.match(section, /^ \(2; 1 stale\)/);
  assert.match(
    section,
    /### `company-goals`\n\nFetched [^\n]+ \(0 min ago\); fresh until [^\n]+\.\n\nQ4: exports first/,
  );
  assert.match(
    section,
    /### `live-bugs`\n\nFetched [^\n]+; \*\*stale\*\* since [^\n]+\.\n\nExport timeout hits 12 customers/,
  );
  assert.equal(system.store.rankings.currentRanking()?.status, 'ok');
});

test('with no signal stored the queue is still ranked, and says none is stored', async () => {
  const brain = new ScriptedRanker(reversing);
  const system = fleet(brain);
  await threeParts(system);
  assert.equal(brain.calls.length, 1);
  assert.match(signalsSection(brain.calls[0]!.message), /None stored yet/);
});

test('a signals refresh that ends after the current order re-ranks the queue', async () => {
  const brain = new ScriptedRanker(reversing);
  const system = fleet(brain);
  await threeParts(system);
  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.equal(brain.calls.length, 1, 'nothing new: the order is reused');

  await new Promise((resolve) => setTimeout(resolve, 5));
  seedSignal(system, 'live-bugs', 'Export timeout hits 40 customers', 60);
  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.equal(brain.calls.length, 2);
  assert.match(brain.calls[1]!.message, /project signals were refreshed since your last order/);
  assert.match(brain.calls[1]!.message, /Export timeout hits 40 customers/);

  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.equal(brain.calls.length, 2, 'the new order has seen the refresh');
});

test('a signals refresh that kept nothing does not re-rank the queue', async () => {
  const brain = new ScriptedRanker(reversing);
  const system = fleet(brain);
  await threeParts(system);
  assert.equal(brain.calls.length, 1);

  await new Promise((resolve) => setTimeout(resolve, 5));
  system.store.signals.startRefresh('empty');
  system.store.signals.endRefresh('empty', { status: 'ok', summary: 'Nothing reachable', costUsd: null, signals: [] });
  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.equal(brain.calls.length, 1);
});

test('a ranking turn that failed after seeing a refresh does not wake again for it', async () => {
  let fail = false;
  const brain = new ScriptedRanker((input) => (fail ? { kind: 'failed', why: 'boom', usage: null } : reversing(input)));
  const system = fleet(brain);
  await threeParts(system);
  assert.equal(brain.calls.length, 1);

  fail = true;
  await new Promise((resolve) => setTimeout(resolve, 5));
  seedSignal(system, 'live-bugs', 'Export timeout hits 40 customers', 60);
  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.equal(brain.calls.length, 2);

  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.equal(brain.calls.length, 2, 'the failed turn already saw the refresh');
});

// → docs/spec/14-priorities.md#urgent-asks

test('an answer marks only asks it was shown, and an empty queue needs no order', () => {
  const parsed = parseRanking(
    '{"urgent":[{"ask":"esc-1","reason":"customers hit"},{"ask":"esc-9","reason":"?"},{"ask":"esc-2","reason":""}]}',
    new Set(),
    new Set(['esc-1', 'esc-2']),
  );
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.entries, []);
  assert.deepEqual(parsed.asks, [
    { askId: 'esc-1', reason: 'customers hit' },
    { askId: 'esc-2', reason: null },
  ]);
  assert.deepEqual(parsed.dropped, ['esc-9', 'esc-2']);
});

function raiseQuestion(system: System): string {
  return system.store.escalations.createEscalation({
    type: 'answer_question',
    prompt: 'Turn the flag off for the failing tenant?',
    context: { originRef: 'issue:12' },
    agentId: null,
    taskId: null,
  }).id;
}

function marking(id: string): (input: RankInput) => TurnOutcome {
  return () => ({
    kind: 'ok',
    usage: null,
    text: JSON.stringify({ summary: 'Read', order: [], urgent: [{ ask: id, reason: 'Customers hit it now' }] }),
  });
}

test('a standing ask wakes a reading without contention, and the reading puts its urgent ask first', async () => {
  let id = '';
  const brain = new ScriptedRanker((input) => marking(id)(input));
  const system = fleet(brain, { maxConcurrentAgents: 5 });
  id = raiseQuestion(system);
  await system.harness.runCycle('manual');
  await system.priorities!.settled();

  assert.equal(brain.calls.length, 1);
  assert.match(brain.calls[0]!.message, new RegExp(`\`${id}\``));
  assert.match(brain.calls[0]!.message, /"urgent"/);
  const row = askQueue(system).find((r) => r.id === id);
  assert.deepEqual(row?.priority, { reason: 'Customers hit it now' });
  assert.equal(row?.urgency, 'now');

  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.equal(brain.calls.length, 1, 'an ask already read does not wake another turn');

  system.config.priorities.enabled = false;
  assert.equal(askQueue(system).find((r) => r.id === id)?.priority, undefined, 'off, no reason applies');
});

test('a new ask wakes a fresh reading, which can clear an earlier mark', async () => {
  const answers: string[] = [];
  const brain = new ScriptedRanker((input) => marking(answers.shift() ?? '')(input));
  const system = fleet(brain, { maxConcurrentAgents: 5 });
  const first = raiseQuestion(system);
  answers.push(first);
  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.ok(askQueue(system).find((r) => r.id === first)?.priority);

  const second = raiseQuestion(system);
  answers.push('none');
  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.equal(brain.calls.length, 2);
  assert.match(brain.calls[1]!.message, /1 ask\(s\) waiting on the operator are not in your last reading/);
  assert.ok(
    askQueue(system).every((r) => r.priority === undefined),
    `${second} and ${first} are ordinary now`,
  );
});

test('the ranking is handed each waiting item’s owner and its case, and a rewritten case re-ranks', async () => {
  const brain = new ScriptedRanker(reversing);
  const system = fleet(brain);
  system.connector.inject({ kind: 'new_issue', number: 50, title: 'Account export' });
  system.store.features.mark(50);
  system.store.supervisor.ensure(50);
  for (const n of [701, 702, 703]) system.store.features.setFeatureOf(n, 50);
  system.store.supervisor.setCase(50, 'Exports block the Acme renewal on Friday (renewal ticket #88).');
  await threeParts(system);

  assert.equal(brain.calls.length, 1);
  const message = brain.calls[0]!.message;
  assert.match(message, /Under: feature #50: Account export\./);
  assert.match(message, /## The owners' cases[\s\S]*### feature #50: Account export[\s\S]*Acme renewal/);
  assert.ok(message.indexOf("## The owners' cases") < message.indexOf('## Project signals'), message);

  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.equal(brain.calls.length, 1, 'an unchanged case wakes nothing');

  await new Promise((r) => setTimeout(r, 5));
  assert.equal(system.store.supervisor.setCase(50, 'Acme renewal moved to next month.'), true);
  await system.harness.runCycle('manual');
  await system.priorities!.settled();
  assert.equal(brain.calls.length, 2, 'a rewritten case re-ranks');
  assert.match(brain.calls[1]!.message, /rewrote its case[\s\S]*Acme renewal moved/);
});

test('an item whose owner wrote no case is named without one, and no cases section is drawn', async () => {
  const brain = new ScriptedRanker(reversing);
  const system = fleet(brain);
  system.store.features.mark(50);
  system.store.supervisor.ensure(50);
  for (const n of [701, 702, 703]) system.store.features.setFeatureOf(n, 50);
  await threeParts(system);
  const message = brain.calls[0]!.message;
  assert.match(message, /Under: feature #50 \(no case written\)\./);
  assert.doesNotMatch(message, /## The owners' cases/);
});
