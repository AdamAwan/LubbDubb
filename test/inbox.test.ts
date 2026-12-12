import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.js';
import type { TurnOutcome } from '../src/agents/headlessTurn.js';
import type { InboxBrain } from '../src/inbox/runner.js';
import { appendLater, parseLater, rewriteLater } from '../src/inbox/later.js';
import { parseMatch } from '../src/inbox/matchJudge.js';
import { relatedLater } from '../src/inbox/related.js';
import { parseSort } from '../src/inbox/sortAnswer.js';
import type { InboxDrop, Issue, LaterItem } from '../src/types.js';
import type { InboxPayload, LaterMatchesPayload } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';

const NOW = '2026-12-03T09:00:00.000Z';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64');

function issue(number: number, title: string, over: Partial<Issue> = {}): Issue {
  return { id: `i${number}`, number, title, body: '', labels: [], state: 'open', linkedPrNumber: null, ...over };
}

const ISSUES = [
  issue(412, 'Checkout revamp', { issueType: 'Feature' }),
  issue(430, 'Payments retry with backoff', {
    parent: { number: 412, title: 'Checkout revamp', issueType: 'Feature', workItemState: 'open', state: 'open' },
  }),
];

class ScriptedBrain implements InboxBrain {
  readonly asked: { message: string; readable: string }[] = [];
  readonly judged: string[] = [];
  judgeAnswer: () => TurnOutcome = () => ({ kind: 'ok', usage: null, text: '{"related":[]}' });
  constructor(private readonly answer: () => TurnOutcome) {}
  sort(input: { message: string; readable: string }): Promise<TurnOutcome> {
    this.asked.push(input);
    return Promise.resolve(this.answer());
  }
  judge(input: { message: string }): Promise<TurnOutcome> {
    this.judged.push(input.message);
    return Promise.resolve(this.judgeAnswer());
  }
}

const ANSWER = JSON.stringify({
  items: [
    { kind: 'decision', title: 'No new payment providers this year', quote: 'finance says no', home: 412, why: 'x' },
    { kind: 'work', title: 'Order history page is slow', quote: 'slow order history', home: null, why: 'no story' },
    { kind: 'preference', title: 'Sam likes flags', quote: 'flags', home: 999, why: 'not offered' },
    { kind: 'gossip', title: 'Lunch', quote: '', home: null, why: '' },
  ],
});

function build(opts: { discussions?: boolean; answer?: () => TurnOutcome } = {}): {
  system: System;
  brain: ScriptedBrain;
  folder: string;
} {
  const root = mkdtempSync(join(tmpdir(), 'lubbdubb-inbox-'));
  const repoRoot = join(root, 'widgets');
  mkdirSync(repoRoot);
  const brain = new ScriptedBrain(opts.answer ?? (() => ({ kind: 'ok', usage: null, text: ANSWER })));
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      dbPath: ':memory:',
      repoRoot,
      deskRoot: join(root, 'desk'),
      worktreeRoot: join(root, 'wt'),
      heartbeatIntervalMs: 999_999,
      ...(opts.discussions === false ? {} : { discussionsDir: join(root, 'notes') }),
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {}, inboxBrain: brain },
  );
  system.store.world.setWorldBaseline({ takenAt: NOW, pullRequests: [], issues: ISSUES });
  return { system, brain, folder: join(root, 'notes', 'widgets') };
}

test('a drop with text and a pasted screenshot is kept as files and sorted into items', async () => {
  const { system, brain, folder } = build();
  const { app } = await buildApp(system);
  const res = await app.inject({
    method: 'POST',
    url: '/api/inbox',
    payload: { text: 'Call with Priya', from: 'Priya', attachments: [{ name: 'shot.png', data: PNG }] },
  });
  assert.equal(res.statusCode, 200, res.body);
  const drop = (res.json() as { drop: InboxDrop }).drop;
  assert.equal(drop.images.length, 1);
  assert.ok(existsSync(join(folder, 'inbox', drop.id, drop.images[0]!.file)));
  await system.inboxSorter!.settled();

  assert.equal(brain.asked.length, 1);
  assert.match(brain.asked[0]!.message, /Call with Priya/);
  assert.match(brain.asked[0]!.message, /image-1\.png/);
  assert.match(brain.asked[0]!.message, /#430 story: Payments retry/);
  assert.equal(brain.asked[0]!.readable, join(folder, 'inbox'));

  const inbox = (await app.inject({ method: 'GET', url: '/api/inbox' })).json() as InboxPayload;
  const sorted = inbox.drops[0]!;
  assert.equal(sorted.status, 'sorted');
  assert.deepEqual(
    sorted.items.map((i) => [i.kind, i.home]),
    [
      ['decision', 412],
      ['work', null],
      ['preference', null],
    ],
    'an unknown kind is left out, and a home not offered becomes null',
  );
  const image = await app.inject({ method: 'GET', url: `/api/inbox/${drop.id}/images/image-1.png` });
  assert.equal(image.statusCode, 200);
  assert.equal(image.headers['content-type'], 'image/png');
  await app.close();
  system.store.close();
});

test('accepting writes the discussion file; parking writes Later; undo takes it back out', async () => {
  const { system, folder } = build();
  const { app } = await buildApp(system);
  await app.inject({ method: 'POST', url: '/api/inbox', payload: { text: 'notes' } });
  await system.inboxSorter!.settled();
  const drop = ((await app.inject({ method: 'GET', url: '/api/inbox' })).json() as InboxPayload).drops[0]!;
  const [decision, work] = drop.items;

  const accept = await app.inject({
    method: 'POST',
    url: `/api/inbox/${drop.id}/items/${decision!.id}`,
    payload: { action: 'accept' },
  });
  assert.equal(accept.statusCode, 200, accept.body);
  const entry = system.discussions.read(412)?.entries.at(-1);
  assert.equal(entry?.kind, 'decision');
  assert.equal(entry?.author, 'operator (via the inbox)');
  assert.match(entry?.body ?? '', /No new payment providers/);
  const undoAccepted = await app.inject({
    method: 'POST',
    url: `/api/inbox/${drop.id}/items/${decision!.id}`,
    payload: { action: 'reopen' },
  });
  assert.equal(undoAccepted.statusCode, 409, 'an entry already in a discussion file is changed there');

  const park = await app.inject({
    method: 'POST',
    url: `/api/inbox/${drop.id}/items/${work!.id}`,
    payload: { action: 'park' },
  });
  assert.equal(park.statusCode, 200, park.body);
  assert.match(readFileSync(join(folder, 'later.md'), 'utf8'), /## Work · \d{4}-\d{2}-\d{2} \^l-[0-9a-f]{4}/);
  assert.equal(system.inbox.readLater().length, 1);
  assert.deepEqual(system.discussions.numbers(), [412], 'Later and the inbox are not read as discussion files');

  await app.inject({ method: 'POST', url: `/api/inbox/${drop.id}/items/${work!.id}`, payload: { action: 'reopen' } });
  assert.equal(system.inbox.readLater().length, 0);
  await app.close();
  system.store.close();
});

test('a parked item comes back on a related goal, moves into its discussion, and "not related" hides it', async () => {
  const { system } = build();
  const { app } = await buildApp(system);
  const slow = system.inbox.park({ kind: 'work', title: 'Order history is slow', body: '', from: null, about: null });
  const retry = system.inbox.park({
    kind: 'feedback',
    title: 'Retries should back off',
    body: '> users saw payments retry three times in a second',
    from: 'Support',
    about: null,
  });
  const forFeature = system.inbox.park({ kind: 'preference', title: 'Use flags', body: '', from: null, about: 412 });

  const read = async (): Promise<string[]> =>
    ((await app.inject({ method: 'GET', url: '/api/inbox/related/430' })).json() as LaterMatchesPayload).matches.map(
      (m) => m.item.id,
    );
  assert.deepEqual(await read(), [forFeature.id, retry.id]);
  assert.ok(!(await read()).includes(slow.id));

  await app.inject({ method: 'POST', url: `/api/inbox/later/${retry.id}`, payload: { action: 'move', number: 430 } });
  assert.match(system.discussions.read(430)?.entries.at(-1)?.body ?? '', /Retries should back off/);
  await app.inject({
    method: 'POST',
    url: `/api/inbox/later/${forFeature.id}`,
    payload: { action: 'not-related', number: 430 },
  });
  assert.deepEqual(await read(), []);
  assert.deepEqual(
    system.inbox.readLater().map((i) => i.id),
    [slow.id, forFeature.id],
  );
  await app.close();
  system.store.close();
});

test('a match turn judges which parked items belong with a goal, and its reason is shown', async () => {
  const { system, brain } = build();
  const { app } = await buildApp(system);
  const retry = system.inbox.park({
    kind: 'feedback',
    title: 'Customers get charged twice when the card times out',
    body: '',
    from: 'Support',
    about: null,
  });
  const slow = system.inbox.park({ kind: 'work', title: 'Order history is slow', body: '', from: null, about: null });
  const named = system.inbox.park({ kind: 'preference', title: 'Use flags', body: '', from: null, about: 412 });
  const away = system.inbox.park({ kind: 'work', title: 'Payments retry wording', body: '', from: null, about: null });
  system.inbox.notRelated(away.id, 430);
  brain.judgeAnswer = () => ({
    kind: 'ok',
    usage: null,
    text: JSON.stringify({
      related: [{ id: retry.id, why: 'A double charge is what backoff stops' }, { id: 'l-ffff' }],
    }),
  });
  const read = async (): Promise<LaterMatchesPayload> =>
    (await app.inject({ method: 'GET', url: '/api/inbox/related/430' })).json() as LaterMatchesPayload;

  assert.deepEqual(
    (await read()).matches.map((m) => m.item.id),
    [named.id],
  );
  await system.inboxMatcher!.settled();
  assert.equal(brain.judged.length, 1);
  assert.match(brain.judged[0]!, new RegExp(retry.id));
  assert.match(brain.judged[0]!, new RegExp(slow.id));
  assert.doesNotMatch(brain.judged[0]!, new RegExp(`${named.id}|${away.id}`));

  const judged = await read();
  assert.deepEqual(
    judged.matches.map((m) => [m.item.id, m.why]),
    [
      [named.id, null],
      [retry.id, 'A double charge is what backoff stops'],
    ],
  );
  await system.inboxMatcher!.settled();
  assert.equal(brain.judged.length, 1, 'a fresh verdict is not judged again');
  await app.close();
  system.store.close();
});

test('a verdict is judged again when a new item is parked or the goal is renamed, not when an item leaves', async () => {
  const { system, brain } = build();
  const goal = { number: 430, title: 'Payments retry with backoff', feature: null };
  const first = system.inbox.park({ kind: 'work', title: 'One', body: '', from: null, about: null });
  const second = system.inbox.park({ kind: 'work', title: 'Two', body: '', from: null, about: null });
  const ask = async (g = goal): Promise<void> => {
    system.inboxMatcher!.want(g);
    await system.inboxMatcher!.settled();
  };
  await ask();
  assert.equal(brain.judged.length, 1);
  system.inbox.unpark(first.id);
  await ask();
  assert.equal(brain.judged.length, 1);
  system.inbox.park({ kind: 'work', title: 'Three', body: '', from: null, about: null });
  await ask();
  assert.equal(brain.judged.length, 2);
  await ask({ ...goal, title: 'Payments retry with jitter' });
  assert.equal(brain.judged.length, 3);
  assert.match(brain.judged[2]!, new RegExp(second.id));
  system.store.close();
});

test('a failed match turn is recorded, falls back to shared words and is not retried until something changes', async () => {
  const { system, brain } = build();
  brain.judgeAnswer = () => ({ kind: 'failed', why: 'the process exited', usage: null });
  const logged: string[] = [];
  system.errors.on('logged', (entry) => logged.push(entry.message));
  const retry = system.inbox.park({
    kind: 'work',
    title: 'Payments retry too often',
    body: '',
    from: null,
    about: null,
  });
  const goal = { number: 430, title: 'Payments retry with backoff', feature: null };
  system.inboxMatcher!.want(goal);
  await system.inboxMatcher!.settled();
  system.inboxMatcher!.want(goal);
  await system.inboxMatcher!.settled();
  assert.equal(brain.judged.length, 1);
  assert.deepEqual(logged, ['The inbox match for #430 failed: the process exited']);
  const judgement = system.inbox.readJudgements()[430];
  assert.deepEqual(
    relatedLater(system.inbox.readLater(), goal, judgement).map((m) => m.item.id),
    [retry.id],
  );
  system.store.close();
});

test('the match answer keeps only ids it was shown, at most five', () => {
  const answer = JSON.stringify({
    related: [{ id: 'a', why: 'x' }, { id: 'zz' }, { id: 'a' }, ...'bcdef'.split('').map((id) => ({ id }))],
  });
  const parsed = parseMatch(answer, new Set('abcdef'.split('')));
  assert.ok(parsed.ok);
  assert.deepEqual(
    parsed.related.map((r) => r.id),
    ['a', 'b', 'c', 'd', 'e'],
  );
  assert.deepEqual(parseMatch('{}', new Set()), { ok: false, why: 'the answer had no "related" list' });
});

test('a failed sort is kept with its reason and can be sorted again', async () => {
  let turn = 0;
  const { system } = build({
    answer: () =>
      ++turn === 1 ? { kind: 'ok', usage: null, text: 'no json here' } : { kind: 'ok', usage: null, text: ANSWER },
  });
  const { app } = await buildApp(system);
  await app.inject({ method: 'POST', url: '/api/inbox', payload: { text: 'notes' } });
  await system.inboxSorter!.settled();
  let drop = system.inbox.list()[0]!;
  assert.equal(drop.status, 'failed');
  assert.match(drop.failure ?? '', /no JSON/);
  await app.inject({ method: 'POST', url: `/api/inbox/${drop.id}/again` });
  await system.inboxSorter!.settled();
  drop = system.inbox.list()[0]!;
  assert.equal(drop.status, 'sorted');
  await app.close();
  system.store.close();
});

test('with discussions off the inbox is off and refuses a drop', async () => {
  const { system } = build({ discussions: false });
  const { app } = await buildApp(system);
  assert.equal(system.inboxSorter, null);
  const inbox = (await app.inject({ method: 'GET', url: '/api/inbox' })).json() as InboxPayload;
  assert.equal(inbox.enabled, false);
  const res = await app.inject({ method: 'POST', url: '/api/inbox', payload: { text: 'x' } });
  assert.equal(res.statusCode, 409);
  await app.close();
  system.store.close();
});

test('an empty drop is refused', async () => {
  const { system } = build();
  const { app } = await buildApp(system);
  const res = await app.inject({ method: 'POST', url: '/api/inbox', payload: { text: '   ' } });
  assert.equal(res.statusCode, 400);
  await app.close();
  system.store.close();
});

test('the Later file keeps lines the operator wrote, and an unreadable heading is left alone', () => {
  const item: LaterItem = {
    id: 'l-00aa',
    kind: 'work',
    date: '2026-12-03',
    title: 'Slow page',
    body: '> quote',
    from: 'Priya',
    about: 412,
    notRelated: [],
  };
  let text = appendLater('', item);
  text += '\n## A heading I wrote myself\nkeep me\n';
  text = appendLater(text, { ...item, id: 'l-00bb', title: 'Second' });
  assert.deepEqual(
    parseLater(text).map((i) => [i.id, i.title, i.from, i.about]),
    [
      ['l-00aa', 'Slow page', 'Priya', 412],
      ['l-00bb', 'Second', 'Priya', 412],
    ],
  );
  const changed = rewriteLater(text, 'l-00aa', { ...item, notRelated: [430] })!;
  assert.match(changed, /Not related: #430/);
  assert.match(changed, /keep me/);
  const gone = rewriteLater(changed, 'l-00aa', null)!;
  assert.deepEqual(
    parseLater(gone).map((i) => i.id),
    ['l-00bb'],
  );
  assert.match(gone, /A heading I wrote myself/);
});

test('related needs two shared words or a named home', () => {
  const later = (title: string, about: number | null = null): LaterItem => ({
    id: `l-${title.length.toString(16).padStart(4, '0')}`,
    kind: 'work',
    date: null,
    title,
    body: '',
    from: null,
    about,
    notRelated: [],
  });
  const goal = { number: 430, title: 'Payments retry with backoff', feature: null };
  assert.equal(relatedLater([later('Payments are slow')], goal).length, 0);
  assert.equal(relatedLater([later('Payments retry too often')], goal).length, 1);
  assert.equal(relatedLater([later('Anything at all', 430)], goal).length, 1);
});

test('the sort answer is read from the last JSON object', () => {
  const parsed = parseSort(`thinking...\n\`\`\`json\n${ANSWER}\n\`\`\``, new Set([412]));
  assert.ok(parsed.ok);
  assert.equal(parsed.items.length, 3);
  assert.equal(parsed.dropped, 1);
  assert.deepEqual(parseSort('nothing', new Set()), { ok: false, why: 'the answer held no JSON object' });
});

test('a drop file that cannot be parsed is left out and recorded', () => {
  const { system, folder } = build();
  mkdirSync(join(folder, 'inbox', '20261203-090000-abcd'), { recursive: true });
  writeFileSync(join(folder, 'inbox', '20261203-090000-abcd', 'drop.json'), '{not json');
  const logged: string[] = [];
  system.errors.on('logged', (entry) => logged.push(entry.message));
  assert.deepEqual(system.inbox.list(), []);
  assert.deepEqual(logged, ['The inbox drop 20261203-090000-abcd could not be read; it is left out.']);
  system.store.close();
});

test('undo refuses a parked item that has already been moved out of Later', async () => {
  const { system } = build();
  const { app } = await buildApp(system);
  await app.inject({ method: 'POST', url: '/api/inbox', payload: { text: 'notes' } });
  await system.inboxSorter!.settled();
  const drop = ((await app.inject({ method: 'GET', url: '/api/inbox' })).json() as InboxPayload).drops[0]!;
  const work = drop.items[1]!;
  await app.inject({ method: 'POST', url: `/api/inbox/${drop.id}/items/${work.id}`, payload: { action: 'park' } });
  const later = system.inbox.readLater()[0]!;
  const move = await app.inject({
    method: 'POST',
    url: `/api/inbox/later/${later.id}`,
    payload: { action: 'move', number: 430 },
  });
  assert.equal(move.statusCode, 200, move.body);
  const undo = await app.inject({
    method: 'POST',
    url: `/api/inbox/${drop.id}/items/${work.id}`,
    payload: { action: 'reopen' },
  });
  assert.equal(undo.statusCode, 409, 'reopening it would let it be added a second time');
  await app.close();
  system.store.close();
});

test('a sort cut short by shutdown leaves its drop sorting, for the restart to reset', async () => {
  let release: (outcome: TurnOutcome) => void = () => {};
  const { system } = build({ answer: () => ({ kind: 'ok', usage: null, text: ANSWER }) });
  const brain: InboxBrain = {
    sort: () => new Promise<TurnOutcome>((resolve) => (release = resolve)),
    judge: () => Promise.resolve({ kind: 'ok', usage: null, text: '{"related":[]}' }),
    stop: () => release({ kind: 'failed', why: 'the process exited (code null) before the turn ended', usage: null }),
  };
  (system.inboxSorter as unknown as { d: { brain: InboxBrain } }).d.brain = brain;
  const drop = system.inbox.create({ text: 'notes', from: null, about: null, images: [] });
  system.inboxSorter!.nudge();
  await new Promise((resolve) => setImmediate(resolve));
  system.inboxSorter!.stop();
  await system.inboxSorter!.settled();
  assert.equal(system.inbox.get(drop.id)?.status, 'sorting');
  system.store.close();
});

test('a drop.json missing its fields is left out without hiding the others', () => {
  const { system, folder } = build();
  const good = system.inbox.create({ text: 'kept', from: null, about: null, images: [] });
  const badId = '20261203-090000-beef';
  mkdirSync(join(folder, 'inbox', badId), { recursive: true });
  writeFileSync(join(folder, 'inbox', badId, 'drop.json'), '{"id":"20261203-090000-beef"}');
  assert.deepEqual(
    system.inbox.list().map((d) => d.id),
    [good.id],
  );
  system.store.close();
});

test('a Later title or sender holding a line break is written on one line', () => {
  const text = appendLater('', {
    id: 'l-abcd',
    kind: 'work',
    date: '2026-12-03',
    title: 'Slow page\n## Not a heading',
    body: '',
    from: 'Priya\nAbout: #9',
    about: null,
    notRelated: [],
  });
  const [item] = parseLater(text);
  assert.equal(item?.title, 'Slow page ## Not a heading');
  assert.equal(item?.from, 'Priya About: #9');
  assert.equal(item?.about, null);
});
