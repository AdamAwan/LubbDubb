import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appErrorEvents, SupervisorAppErrors } from '../src/supervisor/appErrors.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeEnvironmentProber } from '../src/environments/fakeProber.js';
import type { AppErrorGroupView, AppErrorsPayload } from '../src/wire.js';
import { buildSystem } from './support/system.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';

// → docs/spec/post-merge.md#an-error-on-the-goal

const GOAL = 12;

function group(over: Partial<AppErrorGroupView> = {}): AppErrorGroupView {
  return {
    environment: 'live',
    fingerprint: 'fp-1',
    title: 'NullReferenceException in OrderService.Submit',
    operation: 'POST /orders',
    version: null,
    frames: ['src/Orders/OrderService.cs:118'],
    hasDetail: true,
    url: null,
    firstSeen: '2026-11-01T08:00:00.000Z',
    lastSeen: '2026-11-01T11:00:00.000Z',
    returnedAt: null,
    daily: [],
    key: 'err:shop:aaaa1111',
    state: 'new',
    count: 5,
    ignored: false,
    spike: null,
    link: { goalRef: `issue:${GOAL}`, how: ['frame-match'], why: 'a frame is in the diff', candidates: 1, tied: [] },
    tracker: null,
    triage: null,
    dismissed: [],
    onGoal: { goalRef: `issue:${GOAL}`, basis: 'linked' },
    ...over,
  } as AppErrorGroupView;
}

function payload(groups: AppErrorGroupView[]): AppErrorsPayload {
  return {
    environments: [{ environment: 'live', band: 'live', reading: null, head: null, groups }],
  } as unknown as AppErrorsPayload;
}

function guess(confidence: 'low' | 'medium' | 'high', over: Partial<AppErrorGroupView> = {}): AppErrorGroupView {
  return group({
    link: null,
    onGoal: { goalRef: `issue:${GOAL}`, basis: 'guess' },
    triage: {
      verdict: 'caused-by',
      goalRef: `issue:${GOAL}`,
      confidence,
      reason: 'the stack runs through the changed handler',
      note: null,
      at: null,
      queued: false,
      detailReadAt: null,
      detailQuery: null,
    },
    ...over,
  });
}

test('an error put on a supervised goal is an event; a low guess, an unsupervised goal or no goal is not', () => {
  const goals = new Set([GOAL]);
  const linked = appErrorEvents(payload([group()]), goals);
  assert.equal(linked.length, 1);
  assert.equal(linked[0]!.goal, GOAL);
  assert.match(linked[0]!.summary, /^new error on live: NullReferenceException.*linked by frame-match/);
  assert.equal(linked[0]!.dedupeKey, `app_error:${GOAL}:live:fp-1:new:2026-11-01T08:00:00.000Z`);

  assert.equal(appErrorEvents(payload([guess('medium')]), goals).length, 1, 'a medium guess counts');
  assert.equal(appErrorEvents(payload([guess('low')]), goals).length, 0, 'a low guess is drawn, never woken on');
  assert.equal(appErrorEvents(payload([group({ onGoal: null })]), goals).length, 0);
  assert.equal(appErrorEvents(payload([group()]), new Set([99])).length, 0, 'no supervisor, no event');
});

test('a group that returns is a new episode, and so a new event', () => {
  const first = appErrorEvents(payload([group()]), new Set([GOAL]))[0]!;
  const back = appErrorEvents(
    payload([group({ state: 'returned', returnedAt: '2026-11-03T00:00:00.000Z' })]),
    new Set([GOAL]),
  )[0]!;
  assert.notEqual(first.dedupeKey, back.dedupeKey);
});

test('the source enqueues each episode once for the goal’s supervisor, and never wakes a goal with none', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-sup-errors-'));
  const sys = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      environments: [{ name: 'live', at: 'unused', errors: { list: './errors.sh live {since}' } }] as never,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      environmentProber: new FakeEnvironmentProber(),
      projectConfigFile: join(dir, 'absent.json'),
      errorMirror: () => {},
    },
  );
  try {
    let reads = 0;
    let basis = 'a';
    const source = new SupervisorAppErrors({
      deps: sys.supervisor.deps,
      current: {
        readLinked: () => {
          reads++;
          return Promise.resolve({ payload: payload([group()]) });
        },
        linkBasis: () => basis,
      },
      errors: sys.errors,
    });
    sys.config.supervisor.fleet = false;
    source.run();
    await source.settled();
    assert.equal(reads, 0, 'no supervisor yet, and no fleet supervisor: nothing is read');

    sys.supervisor.events.enqueue({ goal: GOAL, kind: 'goal_opened', summary: 'open' });
    source.run();
    await source.settled();
    const kinds = () => sys.store.supervisor.undeliveredEvents(GOAL).filter((e) => e.kind === 'app_error');
    assert.equal(kinds().length, 1);
    assert.equal(kinds()[0]!.payload.environment, 'live');

    source.run();
    await source.settled();
    assert.equal(reads, 1, 'nothing it reads from moved: not read again');

    basis = 'b';
    source.run();
    await source.settled();
    assert.equal(reads, 2);
    assert.equal(kinds().length, 1, 'the same episode is enqueued once');
  } finally {
    sys.store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
