import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleRequest, type ToolCallResult } from '../src/mcp/protocol.js';
import { buildApp } from '../src/server/app.js';
import { buildModuleTools } from '../src/supervisor/module/moduleTools.js';
import type { SourceHistoryPage, SourceReadsPage } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { buildSystem } from './support/system.js';

// → docs/spec/26-source-reads.md#in-the-cockpit

const MODULE = -1;

const SCRIPT = `console.log(JSON.stringify({ callId: process.env.LUBBDUBB_CALL_ID, seen: 3, summary: 'errors 0', rows: [], errors: 0 }));`;

function bench() {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-reads-cockpit-'));
  const sys = buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      selfUpdate: { enabled: false } as never,
      heartbeatIntervalMs: 999_999,
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
    }),
    { worktrees: new FakeWorktreeManager(), projectConfigFile: join(dir, 'absent.json'), errorMirror: () => {} },
  );
  sys.supervisor.deps.reads.library.write(
    {
      name: 'error-count',
      description: 'Errors since',
      kind: 'lookup',
      args: [],
      personal: false,
      freshMinutes: 0,
      code: SCRIPT,
      author: MODULE,
      reason: 'count checkout errors',
    },
    '2026-12-04T09:00:00.000Z',
  );
  return {
    sys,
    dir,
    close: () => {
      sys.store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function register(sys: ReturnType<typeof bench>['sys']): Promise<number> {
  const answer = await handleRequest(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'read_register',
        arguments: {
          read: { script: 'error-count' },
          everyMinutes: 60,
          condition: { kind: 'number', field: 'errors', op: '>', value: 0 },
          deliver: 'wake',
          reason: 'watch checkout errors',
        },
      },
    },
    buildModuleTools(sys.supervisor.deps, { goal: MODULE, wakeId: 'm' }),
  );
  const result = answer?.result as ToolCallResult;
  return (JSON.parse(result.content[0]!.text) as { read: number }).read;
}

test('the cockpit lists scripts with their runs and standing reads with their last reading, and the operator stops one', async () => {
  const b = bench();
  try {
    const id = await register(b.sys);
    const { app } = await buildApp(b.sys);
    const page = (await app.inject({ method: 'GET', url: '/api/source-reads' })).json() as SourceReadsPage;
    assert.deepEqual(
      page.scripts.map((s) => [s.name, s.author, s.reason, s.runs, s.unknown]),
      [['error-count', MODULE, 'count checkout errors', 1, 0]],
    );
    assert.equal(page.reads[0]!.id, id);
    assert.equal(page.reads[0]!.last?.summary, 'errors 0');

    const stopped = await app.inject({ method: 'POST', url: `/api/source-reads/${id}/stop` });
    assert.equal(stopped.statusCode, 200);
    assert.equal(b.sys.store.reads.getStanding(id)?.status, 'stopped');
    const told = b.sys.store.supervisor.undeliveredEvents(MODULE).filter((e) => e.kind === 'read_ended');
    assert.equal(told.length, 1);
    assert.equal(told[0]!.held, true, 'its owner hears at its next wake');
    assert.equal((await app.inject({ method: 'POST', url: `/api/source-reads/${id}/stop` })).statusCode, 409);
    await app.close();
  } finally {
    b.close();
  }
});

test('Promote queues a worker with the script’s manifest entry and code, and refuses a project script', async () => {
  const b = bench();
  try {
    const { app } = await buildApp(b.sys);
    const res = await app.inject({ method: 'POST', url: '/api/source-scripts/error-count/promote' });
    assert.equal(res.statusCode, 202);
    const job = b.sys.store.jobs.getJob((res.json() as { job: string }).job)!;
    assert.equal(job.kind, 'code');
    assert.match(job.prompt, /`scripts\/error-count\.mjs` in the sources folder/);
    assert.match(job.prompt, /sources folder: `\.claude\/skills\/lubbdubb-sources` \(`sources\.folder`\)/);
    assert.match(job.prompt, /sources skill: `lubbdubb-sources`/);
    assert.match(job.prompt, /"path": "scripts\/error-count\.mjs"/);
    assert.match(job.prompt, /count checkout errors/);
    assert.ok(job.prompt.includes(SCRIPT));

    const skill = join(b.dir, '.claude', 'skills', 'lubbdubb-sources');
    rmSync(skill, { recursive: true, force: true });
    mkdirSync(join(skill, 'scripts'), { recursive: true });
    writeFileSync(join(skill, 'scripts', 'error-count.mjs'), SCRIPT);
    writeFileSync(
      join(skill, 'sources.json'),
      JSON.stringify({
        scripts: [
          { name: 'error-count', description: 'd', kind: 'lookup', args: [], personal: false, freshMinutes: 0 },
        ],
      }),
    );
    const again = await app.inject({ method: 'POST', url: '/api/source-scripts/error-count/promote' });
    assert.equal(again.statusCode, 409);
    assert.equal((await app.inject({ method: 'POST', url: '/api/source-scripts/nope/promote' })).statusCode, 404);
    await app.close();
  } finally {
    b.close();
  }
});

test('the history lists every question asked up and how it was settled, questions of a source, and reads without their rows', async () => {
  const b = bench();
  try {
    await register(b.sys);
    const { store } = b.sys;
    const answered = store.features.ask({
      feature: 50,
      goal: 51,
      prompt: 'Who uses export?',
      options: null,
      recommend: null,
      reason: 'scope',
    });
    store.features.settle(answered.id, 'answered', 'Finance, weekly', null);
    const waiting = store.features.ask({
      feature: 50,
      goal: 52,
      prompt: 'Is CSV enough?',
      options: null,
      recommend: null,
      reason: 'format',
    });
    const { module } = store.modules.upsert('billing', 'docs/billing.md');
    const passed = store.modules.ask({
      module: module.id,
      feature: 50,
      goal: 52,
      prompt: 'Is CSV enough?',
      options: null,
      recommend: null,
      reason: 'format',
      note: null,
      fromQuestion: waiting.id,
    });
    const card = b.sys.escalations.create({
      type: 'answer_question',
      prompt: 'Is CSV enough?',
      context: { originRef: 'issue:52:root' },
    });
    store.modules.settle(passed.id, 'forwarded', null, card.id);
    store.readQuestions.open({
      owner: 50,
      standing: null,
      question: 'Did a customer ask for scheduled exports?',
      reason: 'requirements',
      spec: { kind: 'discussion', issue: 50, sinceMinutes: 1440 },
    });

    const { app } = await buildApp(b.sys);
    const page = (await app.inject({ method: 'GET', url: '/api/source-history' })).json() as SourceHistoryPage;
    assert.deepEqual(
      page.askedFeature.map((q) => [q.id, q.status, q.answer]),
      [
        [waiting.id, 'open', null],
        [answered.id, 'answered', 'Finance, weekly'],
      ],
      'a settled question stays, newest first',
    );
    assert.deepEqual(
      page.askedModule.map((q) => [q.module, q.goal, q.status, q.fromQuestion]),
      [[module.id, 52, 'forwarded', waiting.id]],
      'a question passed up names the goal question it came from',
    );
    assert.deepEqual(
      page.cards.map((c) => c.id),
      [card.id],
      'the card a question was passed to comes with it, so its answer is drawn on the thread',
    );
    assert.deepEqual(
      page.modules.map((m) => m.name),
      ['billing'],
    );
    assert.equal(page.askedSource[0]!.question, 'Did a customer ask for scheduled exports?');
    assert.equal(page.reads.length, 1);
    assert.equal(page.reads[0]!.owner, MODULE);
    assert.equal(page.reads[0]!.summary, 'errors 0');
    assert.equal(page.reads[0]!.rows, null, 'rows stay in the store');

    const limited = (
      await app.inject({ method: 'GET', url: '/api/source-history?limit=1' })
    ).json() as SourceHistoryPage;
    assert.equal(limited.askedFeature.length, 1);
    assert.equal((await app.inject({ method: 'GET', url: '/api/source-history?limit=0' })).statusCode, 400);

    const goal = (await app.inject({ method: 'GET', url: '/api/source-history?owner=52' })).json() as SourceHistoryPage;
    assert.deepEqual(
      goal.askedFeature.map((q) => q.id),
      [waiting.id],
      'a goal sees only what it asked',
    );
    assert.equal(goal.askedModule.length, 1);
    assert.equal(goal.askedSource.length, 0);
    assert.equal(goal.reads.length, 0);

    const feature = (
      await app.inject({ method: 'GET', url: '/api/source-history?owner=50' })
    ).json() as SourceHistoryPage;
    assert.equal(feature.askedFeature.length, 2, 'a feature sees what its goals asked it');
    assert.equal(feature.askedSource.length, 1);

    const mod = (
      await app.inject({ method: 'GET', url: `/api/source-history?owner=${-module.id}` })
    ).json() as SourceHistoryPage;
    assert.equal(mod.askedFeature.length, 0);
    assert.equal(mod.askedModule.length, 1, 'a module sees what was passed up to it');
    assert.equal(mod.reads.length, 1);
    assert.equal((await app.inject({ method: 'GET', url: '/api/source-history?owner=x' })).statusCode, 400);
    await app.close();
  } finally {
    b.close();
  }
});
