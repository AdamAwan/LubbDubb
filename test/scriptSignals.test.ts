import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import type { RefreshInput, SignalsBrain } from '../src/signals/brain.js';
import type { TurnOutcome } from '../src/supervisor/brain.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';
import { workedAsOnePart } from './support/plans.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/signals.md#a-signal-a-script-keeps

class Refresher implements SignalsBrain {
  readonly calls: RefreshInput[] = [];
  constructor(private readonly signals: { name: string; summary: string; freshForMinutes: number }[]) {}
  async refresh(input: RefreshInput): Promise<TurnOutcome> {
    this.calls.push(input);
    return { kind: 'ok', usage: null, text: JSON.stringify({ summary: 'Refreshed', signals: this.signals }) };
  }
}

const ERRORS_SCRIPT = `
import { readFileSync, existsSync } from 'node:fs';
const fail = existsSync('fail');
if (fail) { console.error('the logs are down'); process.exit(2); }
const errors = JSON.parse(readFileSync('errors.json', 'utf8'));
console.log(JSON.stringify({
  callId: process.env.LUBBDUBB_CALL_ID,
  seen: 3,
  summary: errors.length + ' errors matching "' + process.env.LUBBDUBB_ARG_MATCH + '"',
  rows: errors,
}));
`;

interface Bench {
  sys: System;
  dir: string;
  brain: Refresher;
  close(): void;
}

function bench(
  opts: { declare?: Record<string, unknown>; personal?: boolean; brain?: Refresher; config?: Partial<Config> } = {},
): Bench {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-script-signals-'));
  const folder = join(dir, '.claude/skills/lubbdubb-sources');
  mkdirSync(join(folder, 'scripts'), { recursive: true });
  writeFileSync(join(folder, 'scripts/recent-errors.mjs'), ERRORS_SCRIPT);
  writeFileSync(
    join(folder, 'sources.json'),
    JSON.stringify({
      scripts: [
        {
          name: 'recent-errors',
          description: 'Errors logged',
          kind: 'lookup',
          args: [{ name: 'match', type: 'string', description: 'Text' }],
          personal: opts.personal ?? false,
          signal: opts.declare ?? {
            name: 'live-bugs',
            freshForMinutes: 60,
            sinceMinutes: 10_080,
            args: { match: '' },
            entriesBy: 'module',
          },
        },
      ],
    }),
  );
  writeErrors(dir, [
    { module: 'billing', text: 'Charge failed (4×)' },
    { module: 'billing', text: 'Refund timed out (1×)' },
    { module: 'export', text: 'CSV too large (2×)' },
    { text: 'No module (1×)' },
  ]);
  const brain =
    opts.brain ?? new Refresher([{ name: 'company-goals', summary: 'Q4: exports', freshForMinutes: 1_440 }]);
  const sys = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      auth: { enabled: false } as never,
      maxConcurrentAgents: 1,
      standup: { enabled: false } as never,
      ...opts.config,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      projectConfigFile: join(dir, 'absent.json'),
      errorMirror: () => {},
      signalsBrain: brain,
    },
  );
  return {
    sys,
    dir,
    brain,
    close: () => {
      sys.store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function writeErrors(dir: string, rows: Record<string, unknown>[]): void {
  writeFileSync(join(dir, 'errors.json'), JSON.stringify(rows));
}

async function contention(sys: System): Promise<void> {
  for (const n of [801, 802]) {
    sys.connector.inject({ kind: 'new_issue', number: n, title: `Bug ${n}` });
    workedAsOnePart(sys.store, n);
  }
  await cycle(sys);
}

async function cycle(sys: System): Promise<void> {
  await sys.harness.runCycle('manual');
  await sys.signals!.settled();
}

const scriptRefreshes = (sys: System) => sys.store.signals.listRefreshes(50, true).filter((r) => r.script !== null);
const signal = (sys: System, name: string) => sys.store.signals.listSignals().find((s) => s.name === name);

test('a signal a project script declares is kept by running the script, split by the declared field, with no model turn for it', async () => {
  const b = bench();
  try {
    await contention(b.sys);
    const kept = signal(b.sys, 'live-bugs');
    assert.match(kept?.summary ?? '', /^4 errors matching ""$/);
    assert.deepEqual(kept?.entries, [
      { feature: null, module: 'billing', summary: 'Charge failed (4×); Refund timed out (1×)' },
      { feature: null, module: 'export', summary: 'CSV too large (2×)' },
    ]);
    const fresh = Date.parse(kept!.freshUntil) - Date.parse(kept!.fetchedAt);
    assert.equal(fresh, 60 * 60_000);
    assert.deepEqual(
      scriptRefreshes(b.sys).map((r) => [r.script, r.status, r.costUsd]),
      [['recent-errors', 'ok', null]],
    );

    assert.equal(b.brain.calls.length, 1, 'the turn still keeps the signals no script keeps');
    const message = b.brain.calls[0]!.message;
    assert.match(message, /## Kept by a script, not by you[\s\S]*`live-bugs`/);
    assert.doesNotMatch(message, /### `live-bugs`/);
    assert.equal(b.sys.store.signals.countStartedSince(new Date(0).toISOString()), 1, 'only the turn is budgeted');
    assert.equal(b.sys.signals!.scriptsBySignal().get('live-bugs'), 'recent-errors');
  } finally {
    b.close();
  }
});

test('what the turn answers for a signal a script keeps is dropped, and the script’s summary stands', async () => {
  const b = bench({
    brain: new Refresher([
      { name: 'company-goals', summary: 'Q4: exports', freshForMinutes: 1_440 },
      { name: 'live-bugs', summary: 'the turn guessed', freshForMinutes: 1_440 },
    ]),
  });
  try {
    await contention(b.sys);
    assert.match(signal(b.sys, 'live-bugs')?.summary ?? '', /^4 errors/);
    assert.equal(signal(b.sys, 'company-goals')?.summary, 'Q4: exports');
  } finally {
    b.close();
  }
});

test('a fresh script signal is not run again; a stale one is, and a stale one alone wakes no turn', async () => {
  const b = bench({ brain: new Refresher([]) });
  try {
    await contention(b.sys);
    assert.equal(b.brain.calls.length, 1);
    await cycle(b.sys);
    assert.equal(scriptRefreshes(b.sys).length, 1, 'fresh: not run again');

    b.sys.store.signals.retrySignalAt('live-bugs', new Date(Date.now() - 1_000).toISOString());
    writeErrors(b.dir, [{ module: 'billing', text: 'Charge failed (9×)' }]);
    await cycle(b.sys);
    assert.equal(scriptRefreshes(b.sys).length, 2);
    assert.equal(signal(b.sys, 'live-bugs')?.entries[0]?.summary, 'Charge failed (9×)');
    assert.equal(b.brain.calls.length, 1, 'a stale script signal is not the turn’s to refresh');
  } finally {
    b.close();
  }
});

test('a script that fails keeps the old summary, says so once, and is retried after minFreshMinutes', async () => {
  const b = bench();
  try {
    await contention(b.sys);
    const before = signal(b.sys, 'live-bugs')!;
    writeFileSync(join(b.dir, 'fail'), '');
    b.sys.store.signals.retrySignalAt('live-bugs', new Date(Date.now() - 1_000).toISOString());
    await cycle(b.sys);

    const after = signal(b.sys, 'live-bugs')!;
    assert.equal(after.summary, before.summary);
    assert.equal(after.fetchedAt, before.fetchedAt);
    const retryIn = Date.parse(after.freshUntil) - Date.now();
    assert.ok(retryIn > 14 * 60_000 && retryIn <= 15 * 60_000, `retried in ${retryIn} ms`);
    const failed = scriptRefreshes(b.sys)[0]!;
    assert.equal(failed.status, 'failed');
    assert.match(failed.summary ?? '', /the logs are down/);

    await cycle(b.sys);
    assert.equal(scriptRefreshes(b.sys).length, 2, 'not run again before its retry');
    const errors = b.sys.store.supervisor
      .listFeed({ limit: 50 })
      .filter((r) => r.kind === 'error' && r.text.includes('recent-errors'));
    assert.equal(errors.length, 1);
  } finally {
    b.close();
  }
});

test('the operator’s ask runs every script signal, fresh or not', async () => {
  const b = bench();
  try {
    await contention(b.sys);
    const started = b.sys.signals!.refreshNow();
    assert.ok(started.ok);
    await b.sys.signals!.settled();
    assert.equal(scriptRefreshes(b.sys).length, 2);
  } finally {
    b.close();
  }
});

test('a personal script keeps no signal, and nothing runs it for one', async () => {
  const b = bench({ personal: true });
  try {
    await contention(b.sys);
    assert.equal(b.sys.supervisor.deps.reads.library.get('recent-errors')?.signal, null);
    assert.equal(signal(b.sys, 'live-bugs'), undefined);
    assert.equal(scriptRefreshes(b.sys).length, 0);
  } finally {
    b.close();
  }
});

test('with no consumer that needs the signals soon, no script runs', async () => {
  const b = bench({ config: { maxConcurrentAgents: 5 } });
  try {
    await contention(b.sys);
    assert.equal(scriptRefreshes(b.sys).length, 0);
  } finally {
    b.close();
  }
});

test('a script run that gives its signal back unchanged does not count as a refresh to the ranking turn', async () => {
  const b = bench({ brain: new Refresher([]) });
  try {
    await contention(b.sys);
    const first = b.sys.store.signals.lastFetchedAt();
    await new Promise((r) => setTimeout(r, 5));
    b.sys.store.signals.retrySignalAt('live-bugs', new Date(Date.now() - 1_000).toISOString());
    await cycle(b.sys);
    assert.equal(scriptRefreshes(b.sys).length, 2);
    assert.equal(b.sys.store.signals.lastFetchedAt(), first, 'unchanged: not a refresh worth a ranking');

    writeErrors(b.dir, [{ module: 'billing', text: 'Charge failed (9×)' }]);
    b.sys.store.signals.retrySignalAt('live-bugs', new Date(Date.now() - 1_000).toISOString());
    await cycle(b.sys);
    assert.ok((b.sys.store.signals.lastFetchedAt() ?? '') > (first ?? ''), 'changed: it is one');
  } finally {
    b.close();
  }
});

test('a bad signal declaration keeps the script as a read, and is reported once', async () => {
  const b = bench({ declare: { freshForMinutes: 0 } });
  try {
    await contention(b.sys);
    await cycle(b.sys);
    const script = b.sys.supervisor.deps.reads.library.get('recent-errors');
    assert.notEqual(script, null, 'still a read supervisors can run');
    assert.equal(script?.signal, null);
    const reported = b.sys.store.errors.listErrors(50).filter((e) => e.message.includes("recent-errors's signal"));
    assert.equal(reported.length, 1);
  } finally {
    b.close();
  }
});
