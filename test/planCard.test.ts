import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { buildApp } from '../src/server/app.js';
import { ingestPlanDocument } from '../src/plans/planIngest.js';
import { validatePlanDocument, type PlanDocument } from '../src/plans/planDocument.js';
import { ADD_TO_PLAN, LEAVE_OUT, misquotedCriteria, planCardNote } from '../src/plans/planCard.js';
import { caveatNotice, planCaveats, replanNote, unacknowledgedCaveats } from '../src/plans/planCaveats.js';
import { unsignedCaveat } from '../src/plans/supervisorSignoff.js';
import { regroupedDocument } from '../src/plans/regroup.js';
import { PLAN_COLUMNS } from '../src/store/schema/plans.js';
import { amendmentNotes } from '../src/plans/planAmendment.js';
import { isOutstanding, isUnchecked } from '../src/plans/caveatRules.js';
import type { Agent, Issue, Plan, PlanCaveat, Proposal } from '../src/types.js';

const ORIGIN = 'issue:101';
const TICKET =
  'Filter the returns page\n\n## Acceptance criteria\n- [ ] Filter by **status**\n- Filters survive a reload';

const CARD = {
  purpose: 'One set of filters that works the same on every page.',
  choices: [
    {
      slug: 'filter-home',
      question: 'Where do the filters live?',
      why: 'Every page reads them from there.',
      options: [{ label: 'In the shared bar' }, { label: 'On this page' }],
      recommended: 'In the shared bar',
    },
  ],
  criteria: [
    { text: 'Filter by status', parts: ['bar'] },
    { text: 'Filters survive a reload', parts: [] },
  ],
  picture: { kind: 'html', before: '<p>none</p>', after: '<p data-criterion="1">Status</p>' },
};

const PARTS = [
  {
    slug: 'bar',
    title: 'Add status to the bar',
    scope: 'web',
    dependsOn: [],
    change: 'changes',
    changeNote: 'the bar',
  },
  {
    slug: 'page',
    title: 'Use it on returns',
    scope: 'web',
    dependsOn: ['bar'],
    change: 'reuses',
    changeNote: 'the bar',
  },
];

const raw = (over: Record<string, unknown> = {}) => ({
  version: 1,
  reason: 'Two seams.',
  risks: 'It touches every page.',
  openQuestions: 'Is the order right?',
  parts: PARTS,
  ...CARD,
  ...over,
});

function parsed(value: unknown): PlanDocument {
  const result = validatePlanDocument(value);
  assert.ok(result.ok, result.ok ? '' : result.error);
  return result.document;
}

const refusal = (value: unknown): string => {
  const result = validatePlanDocument(value);
  return result.ok ? '' : result.error;
};

function build(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-card-'));
  return buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      selfUpdate: { enabled: false } as never,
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

const ingest = (system: System, over: Record<string, unknown> = {}) =>
  ingestPlanDocument(system.store, { doc: parsed(raw(over)), originRef: ORIGIN, title: 'Filter the returns page' });

const plan = (system: System) => system.store.plans.getPlanByOrigin(ORIGIN)!;

const ISSUE = { number: 101, linkedPrNumber: null } as unknown as Issue;

const answer = (id: string, words: string) => ({ id, answer: words });

function ask(system: System): Proposal {
  const { store } = system;
  return store.escalations.createProposal({
    kind: 'plan',
    ref: `${ORIGIN}:plan`,
    escalationId: null,
    action: {
      type: 'propose_plan',
      reason: 'x',
      planId: plan(system).id,
      originRef: ORIGIN,
      caveats: planCaveats(plan(system), ISSUE, [], []),
    },
  } as unknown as Parameters<typeof store.escalations.createProposal>[0]);
}

test('the schema refuses a card the operator could not decide from', () => {
  const [choice] = CARD.choices;
  assert.match(refusal(raw({ choices: [{ ...choice, recommended: 'Elsewhere' }] })), /not one of its options/);
  assert.match(refusal(raw({ choices: [1, 2, 3, 4].map((n) => ({ ...choice, slug: `c${n}` })) })), /at most 3 choices/);
  assert.match(refusal(raw({ criteria: [{ text: 'Filter by status', parts: ['gone'] }] })), /unknown part "gone"/);
});

test('a criterion must be the ticket’s own words, read past its markup', () => {
  const quote = (text: string, source: 'ticket' | 'feature' = 'ticket') =>
    misquotedCriteria([{ text, source, parts: [] }], TICKET);
  assert.deepEqual(quote('Filter by status'), []);
  assert.deepEqual(quote('Filtering works well'), ['Filtering works well']);
  assert.deepEqual(quote('Filtering works well', 'feature'), []);
  assert.deepEqual(
    misquotedCriteria(
      [
        { text: 'Rejects values < 10', source: 'ticket', parts: [] },
        { text: 'Shows an error', source: 'ticket', parts: [] },
      ],
      '- [ ] Rejects values < 10\n- [ ] Shows an error\n\n> quoted',
    ),
    [],
    'a less-than sign opens no tag',
  );
  assert.deepEqual(
    misquotedCriteria(
      [{ text: 'Don’t lose “saved” filters', source: 'ticket', parts: [] }],
      '<li>Don&rsquo;t lose &quot;saved&quot;&#160;filters</li>',
    ),
    [],
  );
});

test('with a card only real problems tick, choices and gaps want an answer, and the rest are notes', () => {
  const system = build();
  ingest(system);
  const kinds = planCaveats(plan(system), ISSUE, system.store.plans.listPlanParts(plan(system).id), []);
  assert.deepEqual(
    kinds.map((c) => [c.id, c.kind]),
    [
      ['choice:filter-home', 'choice'],
      ['gap:1', 'gap'],
      ['open-questions', 'note'],
      ['risks', 'note'],
    ],
  );
  assert.deepEqual(
    unacknowledgedCaveats(kinds, ['choice:filter-home', 'gap:1'], [answer('gap:1', 'maybe')]).map((c) => c.id),
    ['choice:filter-home', 'gap:1'],
    'neither a tick nor words that are not an option answers one',
  );
  assert.match(caveatNotice(kinds), /In the shared bar \(the planner’s choice\)/);
  assert.equal(unsignedCaveat(101, true).kind, 'note');

  const watchHint = { none: 'nothing running changes' } as unknown as Plan['watchHint'];
  const bare = planCaveats({ ...plan(system), card: null, watchHint }, ISSUE, [], []);
  assert.deepEqual(
    unacknowledgedCaveats(bare, []).map((c) => c.id),
    ['open-questions', 'risks', 'watch'],
    'a plan with no card holds on everything, as it did before cards',
  );
  system.store.close();
});

test('only a pick the plan is not built on writes a note to replan from', () => {
  const caveats: PlanCaveat[] = [
    {
      id: 'choice:a',
      label: 'Where?',
      detail: null,
      kind: 'choice',
      options: [
        { label: 'Here', detail: null },
        { label: 'There', detail: null },
      ],
      recommended: 'Here',
    },
    {
      id: 'gap:0',
      label: 'Survives a reload',
      detail: null,
      kind: 'gap',
      recommended: LEAVE_OUT,
      options: [
        { label: ADD_TO_PLAN, detail: null },
        { label: LEAVE_OUT, detail: null },
      ],
    },
  ];
  assert.equal(replanNote(caveats, [answer('choice:a', 'Here'), answer('gap:0', LEAVE_OUT)], undefined), null);
  const note = replanNote(caveats, [answer('choice:a', 'There'), answer('gap:0', LEAVE_OUT)], 'and quickly');
  assert.match(note!, /Where\? → There \(the plan had: Here\)/);
  assert.match(note!, /Leave this out on purpose.*Survives a reload/);
  assert.match(note!, /and quickly/);
  assert.match(replanNote(caveats, [answer('gap:0', ADD_TO_PLAN)], undefined)!, /Cover this.*Survives a reload/);
});

test('the card is kept by a document that leaves it out, and a part that goes takes its criterion with it', () => {
  const system = build();
  ingest(system);
  assert.equal(plan(system).card?.picture, 'html');
  assert.doesNotMatch(JSON.stringify(plan(system)), /data-criterion/, 'the picture never rides on the plan');

  ingest(system, {
    purpose: undefined,
    choices: undefined,
    criteria: undefined,
    picture: undefined,
    parts: [PARTS[1]].map((p) => ({ ...p, dependsOn: [] })),
  });
  assert.equal(plan(system).card?.purpose, CARD.purpose);
  assert.deepEqual(plan(system).card?.criteria[0]?.parts, [], 'nothing live meets it any more');
  assert.equal(system.store.plans.getPlanPicture(plan(system).id)?.after, CARD.picture.after);
  system.store.close();
});

test('an amendment keeps what it leaves out, and a planner’s own document is the whole card', () => {
  const system = build();
  const part = { choices: undefined, criteria: undefined, picture: undefined, purpose: 'Said better.' };
  ingest(system);
  ingest(system, part);
  assert.equal(plan(system).card?.purpose, 'Said better.');
  assert.equal(plan(system).card?.choices.length, 1);
  assert.equal(plan(system).card?.criteria.length, 2);
  assert.ok(system.store.plans.getPlanPicture(plan(system).id));

  ingestPlanDocument(system.store, { doc: parsed(raw(part)), originRef: ORIGIN, title: 'x', wholeCard: true });
  assert.deepEqual(plan(system).card, { purpose: 'Said better.', choices: [], criteria: [], picture: null });
  assert.equal(system.store.plans.getPlanPicture(plan(system).id), null);
  system.store.close();
});

test('an amendment says where it changes an answer the operator gave or stops covering a criterion', () => {
  const system = build();
  ingest(system);
  const flipped = CARD.choices.map((c) => ({ ...c, recommended: 'On this page' }));
  const doc = parsed(raw({ choices: flipped, criteria: CARD.criteria.map((c) => ({ ...c, parts: [] })) }));
  const notes = amendmentNotes(system.store, plan(system).id, doc);
  assert.equal(notes.length, 2, 'the gap it already had is not news');
  assert.match(notes[0]!, /different answer than the plan you approved.*On this page/);
  assert.match(notes[1]!, /No part covers this any more: "Filter by status"/);
  assert.deepEqual(amendmentNotes(system.store, plan(system).id, parsed(raw())), []);
  system.store.close();
});

test('a plan written again before it is answered takes its ask down with it', () => {
  const system = build();
  ingest(system);
  const { store } = system;
  const asked = ask(system);
  ingest(system);
  assert.equal(store.escalations.getProposal(asked.id)?.status, 'withdrawn');
  store.close();
});

test('a check of the card that never happened is said on it, and holds nothing', () => {
  const system = build();
  ingest(system);
  const passed = {
    ...plan(system),
    featureReview: { status: 'passed' as const, feature: 9, note: 'ran out of time', at: '' },
  };
  const note = planCaveats(passed, ISSUE, [], []).find((c) => c.id === 'feature-unreviewed')!;
  assert.ok(isUnchecked(note));
  assert.equal(isOutstanding(note, false, undefined), false);
  assert.equal(
    planCaveats({ ...passed, card: null }, ISSUE, [], []).some((c) => c.id === 'feature-unreviewed'),
    false,
  );
  system.store.close();
});

test('a regroup carries the card, and a criterion follows its atoms', () => {
  const system = build();
  const atom = (slug: string) => ({ slug, title: slug, intent: 'x', touches: [], dependsOn: [] });
  ingest(system, {
    atoms: [atom('one'), atom('two')],
    parts: PARTS.map((p, i) => ({ ...p, atoms: [i === 0 ? 'one' : 'two'] })),
  });
  const { store } = system;
  const result = regroupedDocument({
    plan: plan(system),
    parts: store.plans.listPlanParts(plan(system).id),
    atoms: store.plans.listPlanAtoms(plan(system).id),
    groups: [{ slug: 'page', atoms: ['one', 'two'] }],
  });
  assert.ok(result.ok, result.ok ? '' : result.error);
  assert.deepEqual(result.document.criteria?.[0]?.parts, ['page']);
  assert.equal(result.document.parts[0]?.change, 'reuses');
  assert.equal(result.document.picture, undefined, 'left out, so the one it has is kept');
  store.close();
});

function planner(system: System): Agent {
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: 'Plan it',
    prompt: 'plan it',
    branch: 'plan/issue/101',
    originRef: `${ORIGIN}:plan`,
    originTitle: 'Filter the returns page',
    originSummary: TICKET,
  });
  return system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
}

test('plan_submit wants a purpose and the ticket’s own words, and writes nothing without them', async () => {
  const system = build();
  const session = system.mcp.session(planner(system).id)!;
  const submit = async (over: Record<string, unknown>): Promise<string> => {
    const { version: _version, ...args } = raw(over);
    const result = (await session.call('plan_submit', args)) as { content: { text?: string }[] };
    return result.content[0]?.text ?? '';
  };
  assert.match(
    await submit({ purpose: undefined, choices: undefined, criteria: undefined, picture: undefined }),
    /purpose: required/,
  );
  assert.match(
    await submit({ criteria: [{ text: 'It is fast', parts: ['bar'] }] }),
    /"It is fast" is not on the ticket/,
  );
  assert.equal(system.store.plans.getPlanByOrigin(ORIGIN), null);
  await submit({});
  assert.equal(plan(system).card?.choices[0]?.recommended, 'In the shared bar');
  assert.equal(system.store.plans.listPlanParts(plan(system).id)[0]?.changeNote, 'the bar');
  system.store.close();
});

test('an accept waits for the picks; agreeing releases the plan and going against it sends it back', async () => {
  for (const [picked, status, verdict] of [
    ['In the shared bar', 'active', 'accepted'],
    ['On this page', 'planning', 'rejected'],
  ] as const) {
    const system = build();
    ingest(system);
    const { store } = system;
    const proposal = ask(system);
    const held = await system.proposals.accept(proposal.id);
    assert.ok(held && 'unacknowledged' in held);
    assert.equal(held.unacknowledged.length, 2);

    await system.proposals.accept(
      proposal.id,
      undefined,
      [],
      [answer('choice:filter-home', picked), answer('gap:1', LEAVE_OUT)],
    );
    assert.equal(plan(system).status, status);
    const settled = store.escalations.getProposal(proposal.id)!;
    assert.equal(settled.status, verdict);
    const kept = store.plans.listPlanCaveatAnswers(plan(system).id);
    if (verdict === 'rejected') {
      assert.match(settled.note!, /On this page \(the plan had: In the shared bar\)/);
      assert.match(plan(system).reason!, /On this page/, 'and the planner is handed it');
      assert.equal(kept.length, 0, 'an answer to a plan that was never released reaches no builder');
    } else assert.equal(kept.length, 2);
    store.close();
  }
});

test('the picture has its own route, and a plan without one is a 404', async () => {
  const system = build();
  ingest(system);
  const { app } = await buildApp(system);
  const read = await app.inject({ method: 'GET', url: `/api/plans/${plan(system).id}/picture` });
  assert.equal(read.statusCode, 200);
  assert.deepEqual(read.json(), CARD.picture);
  assert.equal((await app.inject({ method: 'GET', url: '/api/plans/none/picture' })).statusCode, 404);
  await app.close();
  system.store.close();
});

test('the card’s columns are declared, so a database from before them gains them on boot', () => {
  assert.equal(PLAN_COLUMNS.plans!.card, 'TEXT');
  assert.equal(PLAN_COLUMNS.plan_parts!.change, 'TEXT');
  assert.equal(PLAN_COLUMNS.plan_parts!.change_note, 'TEXT');
});

test('the planner’s note is appended text with no placeholder an override could drop', () => {
  assert.doesNotMatch(planCardNote(), /\{[a-z]+\}/i);
});
