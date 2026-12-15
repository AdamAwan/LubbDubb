import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parsePlanDocument, type PlanDocument } from '../src/plans/planDocument.js';
import { interfacesNote, prototypeNote } from '../src/plans/interfaces.js';
import { ingestPlanDocument } from '../src/plans/planIngest.js';
import { buildPrototypePays } from '../src/insights/prototypePays.js';
import { buildSystem, type System } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import type { Agent, Plan, PlanPart } from '../src/types.js';

// → docs/spec/planning.md#the-prototype-and-the-interfaces

const SHARED = {
  name: 'PlanInterface',
  signature: 'interface PlanInterface { name: string }',
  lives: 'src/types/plans.ts',
  createdBy: 'schema',
  usedBy: ['wire-up'],
};

const DIFF = 'diff --git a/src/types/plans.ts b/src/types/plans.ts\n+export interface PlanInterface {}\n';

function doc(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 1,
    reason: 'The type has to exist before the wiring can use it.',
    parts: [
      { slug: 'schema', title: 'The type', scope: 'src/types' },
      { slug: 'wire-up', title: 'The wiring', scope: 'src/system', dependsOn: ['schema'] },
    ],
    ...over,
  });
}

function parsed(raw: string): PlanDocument {
  const result = parsePlanDocument(raw);
  assert.ok(result.ok, result.ok ? '' : result.error);
  return result.document;
}

function build(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-interfaces-'));
  return buildSystem(
    loadConfig({
      labelPrefix: '',
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      maxConcurrentAgents: 3,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
}

test('a plan with no interfaces parses as it did before them', () => {
  const plain = parsed(doc());
  assert.equal(plain.interfaces, undefined);
  assert.equal(plain.prototype, undefined);
});

test('an interface naming a part the plan does not declare is refused by name', () => {
  const result = parsePlanDocument(doc({ interfaces: [{ ...SHARED, usedBy: ['nowhere'] }] }));
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.error, /PlanInterface.*unknown part "nowhere"/);
  assert.equal(parsePlanDocument(doc({ interfaces: [SHARED] })).ok, true);
});

test('interfaces and the prototype are stored, kept when a later document leaves them out, and the prototype never rides on the plan', () => {
  const system = build();
  const { plan } = ingestPlanDocument(system.store, {
    doc: parsed(doc({ interfaces: [SHARED], prototype: DIFF })),
    originRef: 'issue:390',
    title: 'Issue 390',
  });
  const stored = system.store.plans.getPlan(plan.id);
  assert.deepEqual(stored?.interfaces, [SHARED]);
  assert.ok(stored !== null && !('prototype' in stored), 'the diff is read through plan_prototype, never shipped');
  assert.equal(system.store.plans.getPlanPrototype(plan.id), DIFF);
  assert.deepEqual([...system.store.plans.prototypedPlanIds()], [plan.id]);

  ingestPlanDocument(system.store, { doc: parsed(doc()), originRef: 'issue:390', title: 'Issue 390' });
  assert.deepEqual(system.store.plans.getPlan(plan.id)?.interfaces, [SHARED]);
  assert.equal(system.store.plans.getPlanPrototype(plan.id), DIFF);
  system.store.close();
});

test('a part is shown what it meets on, marked by its own role, and a plan without interfaces adds nothing', () => {
  const note = interfacesNote({ interfaces: [SHARED] }, 'schema');
  assert.match(note, /PlanInterface/);
  assert.match(note, /you create this/);
  assert.match(interfacesNote({ interfaces: [SHARED] }, 'wire-up'), /you use this/);
  assert.match(note, /plan_prototype/);
  assert.match(note, /topic "interfaces"/);
  assert.match(note, /Nobody needs to approve/);
  assert.equal(interfacesNote({ interfaces: [] }, 'schema'), '');
  assert.equal(interfacesNote({}, 'schema'), '');
});

test('the planner note is appended text with no placeholder an override could drop', () => {
  const note = prototypeNote();
  assert.ok(!/\{[a-zA-Z]+\}/.test(note));
  assert.match(note, /more than one part/);
  assert.match(note, /Do not commit it/);
});

function spawnPart(system: System, originRef: string): Agent {
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: `Work ${originRef}`,
    prompt: 'do it',
    branch: 'issue/390/wire-up',
    originRef,
    originTitle: 'Issue 390',
  });
  return system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
}

async function call(system: System, agent: Agent, name: string, args: Record<string, unknown> = {}) {
  const session = system.mcp.session(agent.id);
  assert.ok(session);
  const result = (await session.call(name, args)) as { content: { text: string }[]; isError?: boolean };
  return { isError: result.isError === true, text: result.content[0]?.text ?? '' };
}

test('plan_prototype hands a part the prototype and every interface change recorded so far, and refuses a non-part', async () => {
  const system = build();
  ingestPlanDocument(system.store, {
    doc: parsed(doc({ interfaces: [SHARED], prototype: DIFF })),
    originRef: 'issue:390',
    title: 'Issue 390',
  });
  const sibling = spawnPart(system, 'issue:390:part:schema');
  await call(system, sibling, 'scratch_append', { note: 'PlanInterface gained `lives`.', topic: 'interfaces' });
  await call(system, sibling, 'scratch_append', { note: 'Unrelated note.' });

  const agent = spawnPart(system, 'issue:390:part:wire-up');
  const read = await call(system, agent, 'plan_prototype');
  assert.equal(read.isError, false, read.text);
  const body = JSON.parse(read.text) as { prototype: string; interfaces: unknown[]; changes: { note: string }[] };
  assert.equal(body.prototype, DIFF);
  assert.deepEqual(body.interfaces, [SHARED]);
  assert.deepEqual(
    body.changes.map((c) => c.note),
    ['PlanInterface gained `lives`.'],
  );

  const outsider = spawnPart(system, 'issue:390:plan');
  const refused = await call(system, outsider, 'plan_prototype');
  assert.equal(refused.isError, true);
  assert.match(refused.text, /not a part/);
  system.store.close();
});

function plan(id: string, goal: number, createdAt: string): Plan {
  return { id, originRef: `issue:${goal}`, createdAt } as Plan;
}

function part(planId: string, slug: string, prNumber: number | null): PlanPart {
  return { planId, slug, prNumber, status: 'in_review' } as PlanPart;
}

test('the comparison counts multi-part plans only, on each side, per part with a pull request', () => {
  const T0 = Date.parse('2026-12-01T00:00:00.000Z');
  const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
  const pays = buildPrototypePays({
    plans: [plan('p1', 1, at(30)), plan('p2', 2, at(10)), plan('p3', 3, at(5))],
    parts: [
      part('p1', 'a', 11),
      part('p1', 'b', 12),
      part('p2', 'a', 21),
      part('p2', 'b', 22),
      part('p3', 'only', 31),
      { ...part('p2', 'gone', 23), status: 'retired' },
    ],
    prototyped: new Set(['p1']),
    tasks: [
      { originRef: 'issue:1:plan', createdAt: at(0) },
      { originRef: 'issue:2:plan', createdAt: at(0) },
      { originRef: 'issue:1:part:a', createdAt: at(40) },
      { originRef: 'issue:1:part:a', createdAt: at(35) },
      { originRef: 'issue:2:part:a', createdAt: at(20) },
    ],
    prs: [
      { pr: 11, goal: 1, part: 'issue:1:part:a', openedAt: T0 + 55 * 60_000 },
      { pr: 21, goal: 2, part: 'issue:2:part:a', openedAt: T0 + 120 * 60_000 },
    ],
    sendBacks: [
      { id: 1, goal: 2, at: at(130), kind: 'review_changes', ref: 'pr:21:alice:x', detail: null },
      { id: 2, goal: 2, at: at(140), kind: 'review_changes', ref: 'pr:21:alice:y', detail: null },
      { id: 3, goal: 2, at: at(140), kind: 'verdict', ref: 'pr:22:z:q', detail: null },
    ],
    checkVerdicts: [
      { pr: 21, check: 'test', headSha: 's1', status: 'failing', at: at(121) },
      { pr: 21, check: 'test', headSha: 's1', status: 'failing', at: at(122) },
      { pr: 21, check: 'lint', headSha: 's2', status: 'failing', at: at(123) },
      { pr: 11, check: 'test', headSha: 's9', status: 'passing', at: at(60) },
    ],
    interfaceChanges: new Map([['issue:1', 3]]),
  });
  assert.deepEqual(pays.with, {
    plans: 1,
    parts: 2,
    planMs: 30 * 60_000,
    buildMs: 20 * 60_000,
    reviewRounds: 0,
    failedCi: 0,
    interfaceChanges: 3,
  });
  assert.deepEqual(pays.without, {
    plans: 1,
    parts: 2,
    planMs: 10 * 60_000,
    buildMs: 100 * 60_000,
    reviewRounds: 1,
    failedCi: 1,
    interfaceChanges: 0,
  });
});
