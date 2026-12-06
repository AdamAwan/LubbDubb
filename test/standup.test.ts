import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import { buildApp } from '../src/server/app.js';
import { parseStandup } from '../src/standup/answer.js';
import type { StandupBrain, StandupInput } from '../src/standup/brain.js';
import { dueToday } from '../src/standup/standupDesk.js';
import type { TurnOutcome } from '../src/supervisor/brain.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/17-standup.md

test('the update is the last markdown fence, or the whole answer, and an empty one fails', () => {
  assert.deepEqual(parseStandup('Thinking\n```markdown\n**Done**: #12\n```'), { ok: true, text: '**Done**: #12' });
  assert.deepEqual(parseStandup('  Just text.  '), { ok: true, text: 'Just text.' });
  assert.equal(parseStandup('   ').ok, false);
});

test('the daily time is local, and a weekend is skipped only when asked to', () => {
  const saturday = new Date(2026, 11, 5, 10, 0);
  assert.equal(dueToday(saturday, { time: '09:30', weekdaysOnly: true }), null);
  const due = dueToday(saturday, { time: '09:30', weekdaysOnly: false });
  assert.equal(due?.getHours(), 9);
  assert.equal(due?.getMinutes(), 30);
  assert.equal(due?.getDate(), 5);
});

test('a bad standup time is refused at load', () => {
  assert.throws(() => loadConfig({ standup: { time: '9am' } as never }), /standup\.time/);
});

class ScriptedStandup implements StandupBrain {
  readonly calls: StandupInput[] = [];
  constructor(private readonly answer: (input: StandupInput) => TurnOutcome | Promise<TurnOutcome>) {}
  async write(input: StandupInput): Promise<TurnOutcome> {
    this.calls.push(input);
    return this.answer(input);
  }
}

const written: (input: StandupInput) => TurnOutcome = () => ({
  kind: 'ok',
  usage: null,
  text: '```markdown\n## Done\n- #41 shipped\n```',
});

function fleet(brain: StandupBrain, standup: Partial<Config['standup']> = {}): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-standup-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      auth: { enabled: false } as never,
      standup: { time: '00:00', weekdaysOnly: false, ...standup } as Config['standup'],
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {}, standupBrain: brain },
  );
}

test('the daily update is written once its time has come, from what the supervisors did, and only once a day', async () => {
  const brain = new ScriptedStandup(written);
  const system = fleet(brain);
  system.supervisor.feed.append({ goal: 41, wakeId: 'w1', kind: 'decided', text: 'Verdict: proven on live.' });
  system.supervisor.feed.append({ goal: 41, wakeId: 'w1', kind: 'read', text: 'read the plan' });
  await system.harness.runCycle('manual');
  await system.standup!.settled();
  await system.harness.runCycle('manual');
  await system.standup!.settled();

  assert.equal(brain.calls.length, 1, 'one scheduled update a day');
  const message = brain.calls[0]!.message;
  assert.match(message, /Goal #41/);
  assert.match(message, /\[decided\] Verdict: proven on live\./);
  assert.doesNotMatch(message, /read the plan/, 'reads are not news');

  const [standup] = system.store.standups.listStandups(1);
  assert.equal(standup?.status, 'ok');
  assert.equal(standup?.cause, 'scheduled');
  assert.equal(standup?.text, '## Done\n- #41 shipped');
  assert.ok(system.store.supervisor.listFeed({ limit: 10 }).some((r) => r.goal === null && r.kind === 'decided'));
});

test('nothing is written on schedule with standup.enabled off', async () => {
  const brain = new ScriptedStandup(written);
  const system = fleet(brain, { enabled: false });
  await system.harness.runCycle('manual');
  await system.standup!.settled();
  assert.equal(brain.calls.length, 0);
});

test('a failed turn keeps no update and says why', async () => {
  const brain = new ScriptedStandup(() => ({ kind: 'failed', why: 'boom', usage: null }));
  const system = fleet(brain);
  await system.harness.runCycle('manual');
  await system.standup!.settled();
  const [standup] = system.store.standups.listStandups(1);
  assert.equal(standup?.status, 'failed');
  assert.equal(standup?.why, 'boom');
  assert.equal(system.store.standups.lastOk(), null);
});

test('POST /api/standups writes one now, even when the daily one is off, and refuses while one is being written', async () => {
  let release: (o: TurnOutcome) => void = () => {};
  const brain = new ScriptedStandup(() => new Promise<TurnOutcome>((resolve) => (release = resolve)));
  const system = fleet(brain, { enabled: false });
  const { app } = await buildApp(system);
  const first = await app.inject({ method: 'POST', url: '/api/standups' });
  assert.equal(first.statusCode, 202);
  assert.equal((await app.inject({ method: 'POST', url: '/api/standups' })).statusCode, 409);
  await new Promise((r) => setImmediate(r));
  release(written({ standupId: '', message: '' }));
  await system.standup!.settled();

  const res = await app.inject({ method: 'GET', url: '/api/standups?limit=5' });
  assert.equal(res.statusCode, 200);
  const body = res.json() as { available: boolean; standups: { id: string; status: string; cause: string }[] };
  assert.equal(body.available, true);
  assert.equal(body.standups[0]?.id, (first.json() as { id: string }).id);
  assert.equal(body.standups[0]?.status, 'ok');
  assert.equal(body.standups[0]?.cause, 'asked');
  assert.equal((await app.inject({ method: 'GET', url: '/api/standups?limit=0' })).statusCode, 400);
  await app.close();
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

test('the update is written from the stored signals, stale ones marked, without waiting for a refresh', async () => {
  const brain = new ScriptedStandup(written);
  const system = fleet(brain);
  seedSignal(system, 'company-goals', 'Q4: exports first', 1_440);
  seedSignal(system, 'live-bugs', 'Export timeout hits 12 customers', -60);
  await system.harness.runCycle('manual');
  await system.standup!.settled();

  assert.equal(brain.calls.length, 1, 'a stale signal does not hold the update');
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
});

test('with no signal stored the update is still written, and says none is stored', async () => {
  const brain = new ScriptedStandup(written);
  const system = fleet(brain);
  await system.harness.runCycle('manual');
  await system.standup!.settled();
  assert.equal(brain.calls.length, 1);
  assert.match(signalsSection(brain.calls[0]!.message), /^ \(0; 0 stale\)[\s\S]*None stored yet/);
});
