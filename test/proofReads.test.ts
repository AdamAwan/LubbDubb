import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { issueOriginRef } from '../src/issueOrigins.js';
import { handleRequest, type McpTool, type ToolCallResult } from '../src/mcp/protocol.js';
import { buildSupervisorTools } from '../src/supervisor/tools.js';
import type { ProofItem } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/26-source-reads.md#proof-plans

const GOAL = 12;
const FEATURE = 40;
const START = Date.parse('2026-12-04T09:00:00.000Z');

/** A check that answers whatever state.json says. */
const CHECK = `
import { readFileSync } from 'node:fs';
const state = JSON.parse(readFileSync('state.json', 'utf8'));
console.log(JSON.stringify({ callId: process.env.LUBBDUBB_CALL_ID, seen: state.seen, summary: 'errors ' + state.errors, verdict: state.verdict, env: process.env.LUBBDUBB_ARG_ENVIRONMENT }));
`;

const WATCH: ProofItem = {
  id: 'no-export-errors',
  kind: 'watch',
  looksFor: 'harm',
  what: 'Exports stop failing',
  how: 'export-errors',
  passWhen: 'no errors',
  seenWhen: 'an export ran',
  environment: 'prod',
};

interface Bench {
  sys: System;
  clock: { at: number };
  setState(state: Record<string, unknown>): void;
  tick(minutes?: number): Promise<void>;
  close(): void;
}

function bench(): Bench {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-proof-'));
  const clock = { at: START };
  const sys = buildSystem(
    loadConfig({ dbPath: ':memory:', repoRoot: dir, deskRoot: join(dir, 'desk'), worktreeRoot: join(dir, 'wt') }),
    { worktrees: new FakeWorktreeManager(), projectConfigFile: join(dir, 'absent.json'), errorMirror: () => {} },
  );
  sys.supervisor.deps.now = () => new Date(clock.at);
  sys.supervisor.deps.reads.library.write(
    {
      name: 'export-errors',
      description: 'Export errors since',
      kind: 'check',
      args: [{ name: 'environment', type: 'string', description: 'where' }],
      personal: false,
      freshMinutes: 0,
      code: CHECK,
      author: GOAL,
      reason: 'test',
    },
    new Date(START).toISOString(),
  );
  const setState = (state: Record<string, unknown>) => writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
  setState({ seen: 4, errors: 0, verdict: 'pass' });
  sys.store.supervisor.ensure(GOAL);
  return {
    sys,
    clock,
    setState,
    tick: async (minutes = 61) => {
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

function acceptPlan(b: Bench, items: ProofItem[] = [WATCH]): void {
  const plan = b.sys.store.supervisor.writeProofPlan({ goal: GOAL, items, doneWhen: 'a week clean' });
  b.sys.store.supervisor.setProofPlanStatus(GOAL, plan.version, 'accepted', null);
}

async function call(tools: McpTool[], name: string, args: Record<string, unknown>): Promise<ToolCallResult> {
  const answer = await handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    tools,
  );
  return answer?.result as ToolCallResult;
}

const text = (r: ToolCallResult) => r.content[0]?.text ?? '';

test('a watch item naming a check script is read by the harness once the watch starts, each reading evidence', async () => {
  const b = bench();
  try {
    acceptPlan(b, [WATCH, { ...WATCH, id: 'by-hand', how: 'the export-smoke skill' }]);
    await b.tick(0);
    assert.equal(b.sys.store.reads.proofReadOf(GOAL, WATCH.id), null, 'not before the watch starts');

    b.sys.store.supervisor.setWatch(GOAL, new Date(START).toISOString(), new Date(START + 3 * 3_600_000).toISOString());
    await b.tick(1);
    const read = b.sys.store.reads.proofReadOf(GOAL, WATCH.id);
    assert.ok(read);
    assert.deepEqual(read.spec, {
      kind: 'script',
      script: 'export-errors',
      args: { environment: 'prod' },
      sinceMinutes: 60,
    });
    assert.equal(b.sys.store.reads.proofReadOf(GOAL, 'by-hand'), null, 'a skill is still a worker’s to run');

    const evidence = b.sys.store.supervisor.listEvidence(GOAL);
    assert.equal(evidence.length, 1);
    assert.equal(evidence[0]!.verdict, 'pass');
    assert.equal(evidence[0]!.seen, 4);
    assert.equal(evidence[0]!.byAgent, null, 'recorded by the harness');
    assert.equal(evidence[0]!.environment, 'prod');
    assert.match(evidence[0]!.detail, /"status": "answered"/);

    await b.tick();
    b.setState({ seen: 4, errors: 3, verdict: 'fail' });
    await b.tick();
    const events = b.sys.store.supervisor.undeliveredEvents(GOAL).filter((e) => e.kind === 'evidence');
    assert.deepEqual(
      events.map((e) => [e.payload['verdict'], e.held]),
      [
        ['pass', false],
        ['pass', true],
        ['fail', false],
      ],
      'held unless the verdict changed',
    );
    assert.equal(
      b.sys.store.supervisor.undeliveredEvents(GOAL).some((e) => e.kind === 'read_matched'),
      false,
    );

    await b.tick();
    assert.equal(b.sys.store.reads.getStanding(read.id)?.status, 'ended', 'it ends at the maximum watch');
    assert.equal(b.sys.store.supervisor.undeliveredEvents(GOAL).filter((e) => e.kind === 'read_ended').length, 0);
  } finally {
    b.close();
  }
});

test('a goal hands a read up to its live feature only once its verdict is signed off', async () => {
  const b = bench();
  try {
    acceptPlan(b);
    b.sys.store.supervisor.setWatch(GOAL, new Date(START).toISOString(), new Date(START + 3 * 3_600_000).toISOString());
    await b.tick(1);
    const id = b.sys.store.reads.proofReadOf(GOAL, WATCH.id)!.id;
    const tools = buildSupervisorTools(b.sys.supervisor.deps, { goal: GOAL, wakeId: 'w' });

    const early = await call(tools, 'read_hand_up', { id, reason: 'keep an eye on it' });
    assert.match(text(early), /not signed off yet/);

    const { task } = b.sys.store.humanTasks.recordHumanTask({
      kind: 'outcome',
      title: 'Sign off the verdict on #12: proven',
      detail: '',
      originRef: issueOriginRef('root', GOAL),
      agentId: null,
      taskId: null,
    });
    b.sys.store.humanTasks.settleHumanTask(task.id, 'done', null);
    const alone = await call(tools, 'read_hand_up', { id, reason: 'keep an eye on it' });
    assert.match(text(alone), /no live feature supervisor/);

    b.sys.store.features.mark(FEATURE);
    b.sys.store.supervisor.ensure(FEATURE);
    b.sys.store.features.setFeatureOf(GOAL, FEATURE);
    const handed = await call(tools, 'read_hand_up', { id, reason: 'export health is the feature’s' });
    assert.notEqual(handed.isError, true, text(handed));
    const read = b.sys.store.reads.getStanding(id)!;
    assert.equal(read.owner, FEATURE);
    assert.equal(read.handedFrom, GOAL);
    assert.equal(read.untilAt, null, 'past the goal’s maximum watch');
    assert.equal(read.proofItem, null);
    assert.deepEqual(read.condition, { kind: 'verdict', is: 'fail' });
    assert.equal(read.deliver, 'wake');

    b.setState({ seen: 4, errors: 3, verdict: 'fail' });
    await b.tick(5 * 60);
    assert.equal(b.sys.store.supervisor.listEvidence(GOAL).length, 1, 'no more evidence once handed up');
    assert.equal(b.sys.store.supervisor.undeliveredEvents(FEATURE).filter((e) => e.kind === 'read_matched').length, 1);

    b.sys.store.supervisor.retire(FEATURE);
    await b.tick();
    assert.equal(b.sys.store.reads.getStanding(id)?.status, 'ended', 'it stops with the feature');
  } finally {
    b.close();
  }
});

test('a watch item can stand on its feature’s standing read instead of inventing one', async () => {
  const b = bench();
  try {
    const tools = buildSupervisorTools(b.sys.supervisor.deps, { goal: GOAL, wakeId: 'w' });
    const item = { ...WATCH, id: 'exports-healthy', looksFor: 'effect', environment: undefined };
    const write = (how: string, kind = 'watch') =>
      call(tools, 'proof_plan_write', {
        items: [{ ...item, how, kind }],
        doneWhen: 'a week clean',
        cannotCheck: 'nothing beyond exports',
        reason: 'the feature already reads export errors',
      });

    assert.match(text(await write('read:#1')), /no live feature supervisor/);

    b.sys.store.features.mark(FEATURE);
    b.sys.store.supervisor.ensure(FEATURE);
    b.sys.store.features.setFeatureOf(GOAL, FEATURE);
    const standing = (owner: number) =>
      b.sys.store.reads.addStanding({
        owner,
        spec: { kind: 'script', script: 'export-errors', args: { environment: 'prod' }, sinceMinutes: 1440 },
        everyMinutes: 1440,
        untilAt: null,
        condition: { kind: 'verdict', is: 'fail' },
        deliver: 'wake',
        reason: 'export health',
        nextDueAt: new Date(START + 86_400_000).toISOString(),
        lastRunId: null,
        lastAnswered: null,
      });
    const others = standing(99);
    assert.match(text(await write(`read:#${String(others.id)}`)), /not a standing read of your feature #40/);
    const ours = standing(FEATURE);
    assert.match(text(await write(`read:#${String(ours.id)}`, 'test')), /only a watch item/);

    const written = await write(`read:#${String(ours.id)}`);
    assert.notEqual(written.isError, true, text(written));
    const plan = b.sys.store.supervisor.newestProofPlan(GOAL)!;
    b.sys.store.supervisor.setProofPlanStatus(GOAL, plan.version, 'accepted', null);
    b.sys.store.supervisor.setWatch(GOAL, new Date(START).toISOString(), new Date(START + 3 * 3_600_000).toISOString());
    await b.tick(1);

    const read = b.sys.store.reads.proofReadOf(GOAL, 'exports-healthy');
    assert.ok(read, 'the harness reads it for the goal');
    assert.equal(read.owner, GOAL);
    assert.deepEqual(read.spec, { ...ours.spec, sinceMinutes: 60 });
    assert.equal(b.sys.store.reads.getStanding(ours.id)?.owner, FEATURE, 'the feature keeps its own read');
    const evidence = b.sys.store.supervisor.listEvidence(GOAL);
    assert.equal(evidence.length, 1);
    assert.equal(evidence[0]!.item, 'exports-healthy');
    assert.equal(evidence[0]!.verdict, 'pass');
    assert.equal(evidence[0]!.environment, 'prod');
  } finally {
    b.close();
  }
});
