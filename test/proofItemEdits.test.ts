import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.js';
import type { ProofItem } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/post-merge.md#the-operator-edits-or-reads-an-item

const GOAL = 12;
const START = Date.parse('2026-12-04T09:00:00.000Z');

const CHECK = `console.log(JSON.stringify({ callId: process.env.LUBBDUBB_CALL_ID, seen: 3, summary: 'errors 0', verdict: 'pass' }));`;

const WATCH: ProofItem = {
  id: 'no-export-errors',
  kind: 'watch',
  looksFor: 'effect',
  what: 'Exports stop failing',
  how: 'export-errors',
  passWhen: 'no errors',
  seenWhen: 'an export ran',
};
const BY_HAND: ProofItem = { ...WATCH, id: 'by-hand', how: 'the export-smoke skill' };

function bench(): { sys: System; clock: { at: number }; tick: (m?: number) => Promise<void>; close: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-proof-edit-'));
  const clock = { at: START };
  const sys = buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
    }),
    { worktrees: new FakeWorktreeManager(), projectConfigFile: join(dir, 'absent.json'), errorMirror: () => {} },
  );
  sys.supervisor.deps.now = () => new Date(clock.at);
  for (const name of ['export-errors', 'export-errors-eu'])
    sys.supervisor.deps.reads.library.write(
      {
        name,
        description: 'Export errors since',
        kind: 'check',
        args: [],
        personal: false,
        freshMinutes: 0,
        code: CHECK,
        author: GOAL,
        reason: 'test',
      },
      new Date(START).toISOString(),
    );
  writeFileSync(join(dir, 'state.json'), '{}');
  sys.store.supervisor.ensure(GOAL);
  const plan = sys.store.supervisor.writeProofPlan({ goal: GOAL, items: [WATCH, BY_HAND], doneWhen: 'a week clean' });
  sys.store.supervisor.setProofPlanStatus(GOAL, plan.version, 'accepted', null);
  sys.store.supervisor.setWatch(GOAL, new Date(START).toISOString(), new Date(START + 72 * 3_600_000).toISOString());
  return {
    sys,
    clock,
    tick: async (minutes = 1) => {
      clock.at += minutes * 60_000;
      sys.supervisor.standingReads.run();
      await sys.supervisor.standingReads.settled();
    },
    close: () => {
      sys.store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function call(sys: System, method: 'PUT' | 'POST', url: string, payload?: Record<string, unknown>) {
  const { app } = await buildApp(sys);
  const res = await app.inject({ method, url, ...(payload === undefined ? {} : { payload }) });
  await app.close();
  return res;
}

const ITEM = `/api/issues/${GOAL}/proof-plan/items`;

test('editing an item writes an accepted version, tells the supervisor, and re-reads it as the new wording', async () => {
  const b = bench();
  try {
    await b.tick();
    const old = b.sys.store.reads.proofReadOf(GOAL, WATCH.id)!;
    assert.equal(old.spec.kind === 'script' && old.spec.script, 'export-errors');

    const edit = {
      what: WATCH.what,
      how: 'export-errors-eu',
      passWhen: 'no errors in the EU',
      seenWhen: 'an EU export ran',
    };
    const res = await call(b.sys, 'PUT', `${ITEM}/${WATCH.id}`, edit);
    assert.equal(res.statusCode, 200, res.body);
    const plan = b.sys.store.supervisor.newestProofPlan(GOAL)!;
    assert.equal(plan.version, 2);
    assert.equal(plan.status, 'accepted');
    assert.equal(plan.items.find((i) => i.id === WATCH.id)?.how, 'export-errors-eu');

    const told = b.sys.store.supervisor.undeliveredEvents(GOAL).find((e) => e.payload.kind === 'proof_item_edited');
    assert.ok(told, 'the supervisor hears of the edit');
    assert.match(String(told.payload.note), /export-errors" → "export-errors-eu/);

    await b.tick();
    assert.equal(b.sys.store.reads.getStanding(old.id)?.status, 'ended', 'the old wording is read no more');
    const fresh = b.sys.store.reads.proofReadOf(GOAL, WATCH.id)!;
    assert.notEqual(fresh.id, old.id);
    assert.equal(fresh.spec.kind === 'script' && fresh.spec.script, 'export-errors-eu');

    const bad = await call(b.sys, 'PUT', `${ITEM}/${WATCH.id}`, { ...edit, passWhen: ' ' });
    assert.equal(bad.statusCode, 400);
    assert.equal((await call(b.sys, 'PUT', `${ITEM}/nope`, edit)).statusCode, 404);
  } finally {
    b.close();
  }
});

test('a newer accepted plan, however written, ends the read of an item it rewords or drops', async () => {
  const b = bench();
  try {
    await b.tick();
    const old = b.sys.store.reads.proofReadOf(GOAL, WATCH.id)!;
    const v2 = b.sys.store.supervisor.writeProofPlan({ goal: GOAL, items: [WATCH, BY_HAND], doneWhen: 'a week clean' });
    b.sys.store.supervisor.setProofPlanStatus(GOAL, v2.version, 'accepted', null);
    await b.tick();
    assert.equal(b.sys.store.reads.proofReadOf(GOAL, WATCH.id)?.id, old.id, 'the same wording keeps its read');

    const v3 = b.sys.store.supervisor.writeProofPlan({ goal: GOAL, items: [BY_HAND], doneWhen: 'a week clean' });
    b.sys.store.supervisor.setProofPlanStatus(GOAL, v3.version, 'accepted', null);
    await b.tick();
    assert.equal(b.sys.store.reads.getStanding(old.id)?.status, 'ended');
    assert.match(b.sys.store.reads.getStanding(old.id)?.endedWhy ?? '', /dropped from proof plan v3/);

    const v4 = b.sys.store.supervisor.writeProofPlan({ goal: GOAL, items: [WATCH, BY_HAND], doneWhen: 'a week clean' });
    b.sys.store.supervisor.setProofPlanStatus(GOAL, v4.version, 'accepted', null);
    await b.tick();
    const back = b.sys.store.reads.proofReadOf(GOAL, WATCH.id)!;
    assert.notEqual(back.id, old.id, 'an item a later plan restores is read again');
    assert.equal(back.status, 'active');
  } finally {
    b.close();
  }
});

test('Read now makes the harness read due at once, and asks the supervisor where no harness read stands', async () => {
  const b = bench();
  try {
    await b.tick();
    const read = b.sys.store.reads.proofReadOf(GOAL, WATCH.id)!;
    await b.tick(5);
    const before = b.sys.store.supervisor.listEvidence(GOAL).length;
    assert.ok(Date.parse(b.sys.store.reads.getStanding(read.id)!.nextDueAt) > b.clock.at, 'not due yet');

    const now = await call(b.sys, 'POST', `${ITEM}/${WATCH.id}/read-now`);
    assert.equal(now.json<{ by: string }>().by, 'harness');
    await b.sys.supervisor.standingReads.settled();
    assert.equal(b.sys.store.supervisor.listEvidence(GOAL).length, before + 1, 'read straight away');

    const asked = await call(b.sys, 'POST', `${ITEM}/${BY_HAND.id}/read-now`);
    assert.equal(asked.json<{ by: string }>().by, 'supervisor');
    const event = b.sys.store.supervisor
      .undeliveredEvents(GOAL)
      .find((e) => e.payload.kind === 'proof_item_read_asked');
    assert.ok(event);
    assert.equal(event.held, false, 'a reading asked for now wakes the supervisor');
  } finally {
    b.close();
  }
});

test('an item of a plan not yet accepted is neither edited nor read', async () => {
  const b = bench();
  try {
    const plan = b.sys.store.supervisor.writeProofPlan({ goal: GOAL, items: [WATCH, BY_HAND], doneWhen: 'x' });
    assert.equal(plan.status, 'proposed');
    const edit = { what: 'a', how: 'b', passWhen: 'c', seenWhen: 'd' };
    assert.equal((await call(b.sys, 'PUT', `${ITEM}/${WATCH.id}`, edit)).statusCode, 409);
    assert.equal((await call(b.sys, 'POST', `${ITEM}/${WATCH.id}/read-now`)).statusCode, 409);
  } finally {
    b.close();
  }
});
