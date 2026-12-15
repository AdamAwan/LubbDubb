import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildSystem, type System } from './support/system.js';
import { loadConfig } from './support/config.js';
import { buildApp } from '../src/server/app.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { searchRecords, type SearchInputs } from '../src/search/records.js';
import { parseQuery, runSearch } from '../src/search/search.js';
import type { PullRequest, WorldSnapshot } from '../src/types.js';
import type { SearchHit, SearchPayload } from '../src/wire.js';
import { leavesSearch, NOWHERE, placeQuery, readPlace, retypesSearch } from '../web/src/cockpit/place.js';
import { markTerms, searchDoor } from '../web/src/view/search.js';
import { EMPTY_SEARCH_INPUTS as EMPTY } from './support/demoSearch.js';
import { buildFixtureState } from './support/cockpitFixtures.js';

// → docs/spec/search.md

const AT = '2026-08-01T00:00:00.000Z';

function pr(number: number, over: Partial<PullRequest> = {}): PullRequest {
  return {
    id: `pr${number}`,
    number,
    title: `Change ${number}`,
    branch: `fix/${number}`,
    ciStatus: 'passing',
    unresolvedComments: [],
    ...over,
  } as PullRequest;
}

const ticket = (number: number, title: string) => ({
  number,
  title,
  labels: [],
  state: 'closed' as const,
  workItemState: null,
  changedAt: AT,
});

const find = (inputs: Partial<SearchInputs>, q: string) =>
  runSearch(searchRecords({ ...EMPTY, ...inputs }), q).groups.map((g) => [
    g.ref,
    g.hits.map((h) => `${h.kind} ${h.id}`),
  ]);

test('a number is read with or without what it names', () => {
  const kinds = (q: string) => parseQuery(q).number?.kinds ?? null;
  assert.deepEqual(kinds('413'), ['ticket', 'pr']);
  assert.deepEqual(kinds('#413'), ['ticket', 'pr']);
  assert.deepEqual(kinds('PR 413'), ['pr']);
  assert.deepEqual(kinds('pr #413'), ['pr']);
  assert.deepEqual(kinds('!413'), ['pr']);
  assert.deepEqual(kinds('AB#413'), ['ticket']);
  assert.equal(kinds('413 refunds'), null);
  assert.equal(kinds('v413'), null);
});

test('a pull request number finds it first, then the rest of its goal', () => {
  const inputs = {
    tickets: [ticket(390, 'New checkout')],
    pullRequests: [pr(413, { branch: 'issue/390/flag' }), pr(411, { branch: 'issue/390/client' }), pr(500)],
  };
  assert.deepEqual(find(inputs, 'PR 413'), [['issue:390', ['pr 413', 'ticket 390', 'pr 411']]]);
});

test('where a ticket and a pull request share a number, both come back', () => {
  const inputs = { tickets: [ticket(413, 'A story')], pullRequests: [pr(413)] };
  assert.deepEqual(
    find(inputs, '413')
      .map(([ref]) => ref)
      .sort(),
    ['issue:413', 'pr:413'],
  );
  assert.deepEqual(
    find(inputs, 'pr 413').map(([ref]) => ref),
    ['pr:413'],
  );
});

test('a number is matched whole, and a named one only where the text names it', () => {
  const bodies = (body: string, q: string) => find({ pullRequests: [pr(1, { body })] }, q).length;
  assert.equal(bodies('follows #413', '#413'), 1);
  assert.equal(bodies('follows #4130', '#413'), 0);
  assert.equal(bodies('took 1.413s', '413'), 0);
  assert.equal(bodies('answers 413 to a large body', '413'), 1);
  assert.equal(bodies('answers 413 to a large body', '#413'), 0);
  assert.equal(bodies('see https://github.com/o/r/pull/413', '#413'), 1);
});

test('a phrase needs every word in one record, in any case and order, whole phrases first', () => {
  const inputs = {
    tickets: [ticket(1, 'Gift card refunds'), ticket(2, 'Refunds'), ticket(3, 'Card for a GIFT')],
  };
  assert.deepEqual(
    find(inputs, '  gift   CARD ').map(([ref]) => ref),
    ['issue:1', 'issue:3'],
  );
});

test('a search of punctuation is text, never a pattern', () => {
  const inputs = { pullRequests: [pr(1, { body: 'rate is 100% (a*b)' })] };
  assert.equal(find(inputs, '100%').length, 1);
  assert.equal(find(inputs, '(a*b)').length, 1);
  assert.equal(find(inputs, '1.0').length, 0);
});

test('a snippet is the line that matched, cut around the match', () => {
  const body = `first line\n${'x '.repeat(200)}needle${' y'.repeat(200)}\nlast`;
  const [group] = runSearch(searchRecords({ ...EMPTY, pullRequests: [pr(1, { body })] }), 'needle').groups;
  const snippet = group!.hits[0]!.snippet!;
  assert.match(snippet, /^….*needle.*…$/);
  assert.ok(snippet.length < 200);
});

function build(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-search-'));
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
  const { store } = system;
  store.world.setWorldBaseline({
    takenAt: AT,
    pullRequests: [pr(20, { branch: 'issue/12/one' })],
    closedPullRequests: [],
    issues: [
      {
        id: 'i12',
        number: 12,
        title: 'Reconcile statements',
        body: 'The ledger drifts overnight',
        labels: [],
        state: 'open',
        linkedPrNumber: null,
      },
    ],
  } as unknown as WorldSnapshot);
  store.prArchive.archiveClosedPrs([pr(9, { title: 'Old marmalade work', state: 'closed', closedAt: AT })]);
  const task = store.tasks.createTask({
    kind: 'code',
    title: 'Fix CI',
    prompt: 'p',
    originRef: 'pr:20:ci',
  } as Parameters<typeof store.tasks.createTask>[0]);
  store.escalations.createEscalation({
    type: 'answer_question',
    prompt: 'Which quince wins?',
    context: {},
    agentId: null,
    taskId: task.id,
  } as Parameters<typeof store.escalations.createEscalation>[0]);
  store.supervisor.recordEvidence({
    goal: 12,
    item: 'a',
    environment: null,
    verdict: 'pass',
    seen: 1,
    summary: 'Persimmon totals agree',
    detail: 'd',
    capture: 'durian only in the capture',
    byAgent: null,
  } as Parameters<typeof store.supervisor.recordEvidence>[0]);
  store.supervisor.reviewDecisions.record({ goal: 12, decisions: 'Keep the tamarind', covers: [], reason: 'r' });
  store.scratch.recordRetrospective({
    originRef: 'issue:12',
    summary: 's',
    document: 'We missed the kumquat',
    agentId: 'a',
    taskId: 't',
  });
  return system;
}

test('the route finds every kind of record under its goal, the archive included', async () => {
  const system = build();
  const { app } = await buildApp(system);
  const search = async (q: string) => {
    const res = await app.inject({ method: 'GET', url: `/api/search?q=${encodeURIComponent(q)}` });
    assert.equal(res.statusCode, 200);
    return res.json<SearchPayload>().groups.map((g) => [g.ref, g.title, g.hits.map((h) => h.kind)] as const);
  };
  try {
    const goal = 'Reconcile statements';
    assert.deepEqual(await search('ledger drifts'), [['issue:12', goal, ['ticket']]]);
    assert.deepEqual(await search('quince'), [['issue:12', goal, ['ask']]], 'an ask is placed by its task’s origin');
    assert.deepEqual(await search('persimmon'), [['issue:12', goal, ['evidence']]]);
    assert.deepEqual(await search('tamarind'), [['issue:12', goal, ['decision']]]);
    assert.deepEqual(await search('kumquat'), [['issue:12', goal, ['retro']]]);
    assert.deepEqual(await search('marmalade'), [['pr:9', 'Old marmalade work', ['pr']]]);
    assert.deepEqual(await search('durian'), []);
    const [tied] = await search('#20');
    assert.equal(tied?.[0], 'issue:12');
    assert.deepEqual(tied?.[2].slice(0, 2), ['pr', 'ticket']);
    assert.ok(tied?.[2].includes('run'));
    for (const url of ['/api/search', '/api/search?q=%20', `/api/search?q=${'x'.repeat(201)}`])
      assert.equal((await app.inject({ method: 'GET', url })).statusCode, 400, url);
  } finally {
    await app.close();
    system.store.close();
  }
});

test('a result opens its own surface, else its page, else the tracker, else nothing', () => {
  const state = buildFixtureState();
  const goal = `issue:${state.world.issues[0]!.number}`;
  const hit = (over: Partial<SearchHit>): SearchHit => ({
    kind: 'ticket',
    id: 'x',
    ref: null,
    title: 't',
    snippet: null,
    state: null,
    at: null,
    agentId: null,
    ...over,
  });
  const ask = state.asks[0]!.id;
  const urls = { 'issue:99999': 'https://tracker/99999' };
  assert.deepEqual(searchDoor(hit({ kind: 'ask', id: ask, ref: goal }), goal, state, {}), { to: 'ask', id: ask });
  assert.deepEqual(searchDoor(hit({ kind: 'ask', ref: goal }), goal, state, {}), { to: 'goal', ref: goal, pane: null });
  assert.deepEqual(searchDoor(hit({ kind: 'plan', ref: goal }), goal, state, {}), {
    to: 'goal',
    ref: goal,
    pane: 'plan',
  });
  assert.deepEqual(searchDoor(hit({ kind: 'retro', ref: 'issue:99999' }), null, state, {}), {
    to: 'retro',
    ref: 'issue:99999',
  });
  assert.deepEqual(searchDoor(hit({ ref: 'issue:99999' }), null, state, urls), {
    to: 'tracker',
    href: 'https://tracker/99999',
  });
  assert.equal(searchDoor(hit({ ref: 'issue:99999' }), null, state, {}), null);
  assert.equal(searchDoor(hit({ kind: 'run', agentId: 'gone' }), null, state, {}), null);
});

test('what a search cut is counted', () => {
  const pullRequests = Array.from({ length: 10 }, (_, i) => pr(i + 1, { title: 'fig', branch: `issue/7/${i}` }));
  const [group] = runSearch(searchRecords({ ...EMPTY, pullRequests }), 'fig').groups;
  assert.deepEqual([group!.hits.length, group!.more], [6, 4]);
  const tickets = Array.from({ length: 30 }, (_, i) => ticket(i + 1, 'fig'));
  const found = runSearch(searchRecords({ ...EMPTY, tickets }), 'fig');
  assert.deepEqual([found.groups.length, found.more], [25, 5]);
});

test('marking terms keeps the text whole and reads none of it as a pattern', () => {
  const runs = markTerms('Refund (a*b) refunds', ['refund', '(a*b)']);
  assert.equal(runs.map((run) => run.text).join(''), 'Refund (a*b) refunds');
  assert.deepEqual(
    runs.filter((run) => run.hit).map((run) => run.text),
    ['Refund', '(a*b)', 'refund'],
  );
});

test('the search is a place: it round-trips, retyping is one step, and going anywhere shuts it', () => {
  for (const search of ['', 'card refund', '#413']) {
    const place = { ...NOWHERE, tab: 'prs' as const, search };
    assert.deepEqual(readPlace(placeQuery(place)), place);
  }
  const open = { ...NOWHERE, search: 'a' };
  assert.equal(retypesSearch(open, { ...open, search: 'ab' }), true);
  assert.equal(retypesSearch(NOWHERE, open), false);
  assert.equal(retypesSearch(open, NOWHERE), false);
  const over = { ...open, agent: 'a' };
  assert.deepEqual(leavesSearch(over, { goal: 'issue:1' }), {
    agent: null,
    retro: null,
    scratchpad: null,
    search: null,
    goal: 'issue:1',
  });
  assert.equal(leavesSearch(over, { agent: 'b' }).agent, 'b');
  assert.deepEqual(leavesSearch(over, { search: null }), { search: null });
  assert.deepEqual(leavesSearch({ ...NOWHERE, agent: 'a' }, { goal: 'issue:1' }), { goal: 'issue:1' });
});
