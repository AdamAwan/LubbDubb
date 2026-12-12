import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AskDraft, AskInputs } from '../src/asks/queue.js';
import type { HumanTask } from '../src/types.js';
import { FLEET_CARDS } from '../src/asks/cards/fleet.js';

function human(over: Partial<HumanTask>): HumanTask {
  return {
    id: 't1',
    title: 'Spend',
    detail: null,
    whyYou: null,
    blocking: null,
    originRef: 'issue:12',
    partId: null,
    kind: 'burn',
    agentId: null,
    taskId: null,
    status: 'open',
    resolution: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    resolvedAt: null,
    dismissedAt: null,
    ...over,
  };
}

function draft(kind: keyof typeof FLEET_CARDS, over: Partial<AskDraft> = {}): AskDraft {
  return {
    id: 'r1',
    kind,
    subject: { type: 'human_task', taskId: 't1' },
    group: 'yours',
    title: 'x',
    goalRef: 'issue:12',
    originRef: 'issue:12',
    opens: null,
    agentId: 'a1',
    agentLabel: 'Fix login',
    holding: 0,
    raisedAt: '',
    refusal: { originRef: 'issue:12', pulses: 4, detail: 'd', rule: null, since: '' },
    ...over,
  } as AskDraft;
}

const inputs = {
  humanTasks: [human({})],
  escalations: [],
  build: { live: 2 },
  config: { desktopFolder: '/work/acme', watchLabel: 'x' },
  fleetStall: { since: '', cycles: 5, candidates: ['issue:1', 'issue:2'], refusal: null },
} as unknown as AskInputs;

for (const kind of Object.keys(FLEET_CARDS) as (keyof typeof FLEET_CARDS)[]) {
  test(`${kind} says why in one short line`, () => {
    const { why, waiting } = FLEET_CARDS[kind].frame(draft(kind), inputs);
    assert.ok(why !== '' && why.length <= 200 && !why.includes('\n'));
    if (waiting !== null) assert.ok(waiting.length <= 200 && !waiting.includes('\n'));
  });
}

for (const kind of ['burn', 'supply'] as const) {
  test(`${kind} lets the author's words win`, () => {
    const t = human({ kind, whyYou: 'Only you hold the key', blocking: 'The launch' });
    const frame = FLEET_CARDS[kind].frame(draft(kind), { ...inputs, humanTasks: [t] });
    assert.deepEqual(frame, { why: 'Only you hold the key', waiting: 'The launch' });
  });
}

test('a limit parks its agent, an upgrade names the agents it drains, a stall counts its candidates', () => {
  assert.equal(
    FLEET_CARDS.limit.frame(draft('limit'), inputs).waiting,
    'The agent on “Fix login” is parked until you answer',
  );
  assert.equal(FLEET_CARDS.upgrade.frame(draft('upgrade'), inputs).waiting, '2 agents must finish before it applies.');
  assert.equal(
    FLEET_CARDS.fleet_stall.frame(draft('fleet_stall'), inputs).waiting,
    '2 pieces of queued work cannot start.',
  );
  assert.equal(
    FLEET_CARDS.dispatch.frame(draft('dispatch'), inputs).waiting,
    'Goal #12 cannot start its next piece of work.',
  );
});
