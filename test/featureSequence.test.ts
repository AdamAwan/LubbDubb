import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RuleDispatcher } from '../src/dispatcher/ruleDispatcher.js';
import { DISPATCH_RULES } from '../src/dispatcher/rules.js';
import { Store } from '../src/store/store.js';
import { loadConfig } from './support/config.js';
import { buildDesktopTools } from '../src/mcp/desktopTools.js';
import { DESKTOP_TOOL_NAMES, MCP_TOOL_NAMES } from '../src/mcp/names.js';
import {
  featureSequenceKey,
  featureSequenceSubmitOrigin,
  resequenceVerdict,
  findCycle,
  sequenceableFeatures,
  validateSequenceSubmission,
} from '../src/sequence/sequence.js';
import { linkEdges } from '../src/sequence/readiness.js';
import { heldByAccepting, waitingOnThis, waitsOn, waveOf, wavesOf } from '../web/src/view/sequence.js';
import { spentAppraisalAttempts } from './support/plans.js';
import { planOrigin } from '../src/plans/planning.js';
import { predecessorNote, sequenceBriefing } from '../src/sequence/dossier.js';
import type { DispatchContext, QueueItem } from '../src/dispatcher/dispatcher.js';
import type { FeatureSequence, FeatureSequenceEdge, Issue, IssueRelative } from '../src/types.js';

const NOW = '2026-09-04T12:00:00.000Z';

const FEATURE: IssueRelative = {
  number: 500,
  title: 'Post-deploy watch windows',
  issueType: 'Feature',
  workItemState: 'Active',
  state: 'open',
  body: 'Watch what a deploy does to the things that were meant to stop happening.',
};

function story(number: number, over: Partial<Issue> = {}): Issue {
  return {
    id: `i${number}`,
    number,
    title: `Story ${number}`,
    body: 'do the thing',
    labels: [],
    state: 'open',
    linkedPrNumber: null,
    issueType: 'User Story',
    parent: FEATURE,
    ...over,
  };
}

const everything = (): boolean => true;

function features(issues: Issue[], max = 40) {
  return sequenceableFeatures(issues, ['Feature', 'Epic'], everything, max);
}

function ctx(issues: Issue[], over: Partial<DispatchContext> = {}): DispatchContext {
  return {
    world: { takenAt: NOW, pullRequests: [], issues },
    tasks: [],
    agents: [],
    openEscalations: [],
    queuedJobs: [],
    recentDecisions: [],
    agentHeadroom: 5,
    ...over,
  };
}

function queued(upcoming: QueueItem[] | undefined, origin: string): QueueItem | undefined {
  return upcoming?.find((q) => q.origin === origin);
}

function full(): RuleDispatcher {
  return new RuleDispatcher({ pickup: { sequencing: 'full' } });
}

function sequence(over: Partial<FeatureSequence> = {}): FeatureSequence {
  return {
    originRef: 'issue:500',
    status: 'accepted',
    reason: 'the table has to exist before anything reads it',
    unsure: null,
    standingKey: 'k',
    edges: [{ issue: 12, dependsOn: 11, source: 'inferred', reason: 'reads the table #11 writes' }],
    members: [11, 12],
    answeredBy: 'adam',
    answeredAt: NOW,
    agentId: 'a1',
    taskId: 't1',
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  };
}

test('the key changes when a story is added', () => {
  const before = features([story(11), story(12)])[0]!.key;
  const after = features([story(11), story(12), story(13)])[0]!.key;
  assert.notEqual(before, after);
});

test('the key does not change when a story merges', () => {
  const before = features([story(11), story(12), story(13)])[0]!.key;
  const after = features([story(11, { state: 'closed' }), story(12), story(13)])[0]!.key;
  assert.equal(before, after);
});

test('the key changes when the board gains a Predecessor link', () => {
  const before = features([story(11), story(12)])[0]!.key;
  const after = features([story(11), story(12, { dependsOn: [{ ...FEATURE, number: 11 }] })])[0]!.key;
  assert.notEqual(before, after);
});

test('the key is order-independent', () => {
  assert.equal(featureSequenceKey([11, 12], []), featureSequenceKey([12, 11], []));
});

test('a Feature with one story is not sequenced — there is no order to write', () => {
  assert.deepEqual(features([story(11)]), []);
});

test('a Feature above the cap is not sequenced, and keeps the ordering it had', () => {
  const stories = Array.from({ length: 6 }, (_, i) => story(11 + i));
  assert.equal(features(stories, 5).length, 0);
  assert.equal(features(stories, 6).length, 1);
});

test('a story with no parent belongs to no Feature', () => {
  assert.deepEqual(features([story(11, { parent: null }), story(12, { parent: null })]), []);
});

test('a cycle is found and named', () => {
  const cycle = findCycle([
    { issue: 11, dependsOn: 12 },
    { issue: 12, dependsOn: 13 },
    { issue: 13, dependsOn: 11 },
  ]);
  assert.ok(cycle);
  assert.equal(cycle[0], cycle[cycle.length - 1], 'it comes back as a closed walk');
  assert.deepEqual([...cycle].sort(), [11, 11, 12, 13]);
});

test('a rejoin is not a cycle', () => {
  assert.equal(
    findCycle([
      { issue: 12, dependsOn: 11 },
      { issue: 13, dependsOn: 11 },
      { issue: 14, dependsOn: 12 },
      { issue: 14, dependsOn: 13 },
    ]),
    null,
  );
});

test('a submitted cycle is refused, naming it, and nothing is stored', () => {
  const result = validateSequenceSubmission(
    {
      reason: 'they need each other',
      order: [
        { issue: 11, waitsOn: [12], why: 'a' },
        { issue: 12, waitsOn: [11], why: 'b' },
      ],
    },
    [11, 12],
  );
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.error, /cycle/);
  assert.match(result.ok ? '' : result.error, /#11/);
});

test('an order naming a story the Feature does not have is refused', () => {
  const result = validateSequenceSubmission({ reason: 'r', order: [{ issue: 12, waitsOn: [99], why: 'a' }] }, [11, 12]);
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.error, /#99/);
});

test('a self-edge is refused rather than stored', () => {
  const result = validateSequenceSubmission({ reason: 'r', order: [{ issue: 12, waitsOn: [12], why: 'a' }] }, [12]);
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.error, /cannot wait on itself/);
});

test('an empty order is a real answer, not a rejected one', () => {
  const result = validateSequenceSubmission({ reason: 'these look independent', order: [] }, [11, 12]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.ok ? result.submission.edges : null, []);
});

test('a submission with no reason is refused — an order nobody can argue with', () => {
  const result = validateSequenceSubmission({ order: [] }, [11, 12]);
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.error, /reason is required/);
});

test('every edge is marked inferred, whatever the agent says', () => {
  const result = validateSequenceSubmission(
    { reason: 'r', order: [{ issue: 12, waitsOn: [11], why: 'reads the table', source: 'link' }] },
    [11, 12],
  );
  assert.equal(result.ok, true);
  assert.equal(result.ok ? result.submission.edges[0]!.source : null, 'inferred');
});

test('only the agent dispatched to sequence a Feature may write its order', () => {
  assert.equal(featureSequenceSubmitOrigin('issue:500:sequence').ok, true);
  for (const origin of ['issue:500', 'issue:500:plan', 'issue:500:summary', null]) {
    const refused = featureSequenceSubmitOrigin(origin);
    assert.equal(refused.ok, false, `${origin} is refused`);
    assert.match(refused.ok ? '' : refused.error, /sequence_submit is only for/);
  }
});

test('a Feature with no order gets a sequencer', async () => {
  const { upcoming, actions } = await full().decide(ctx([story(11), story(12)]));
  const row = queued(upcoming, 'issue:500:sequence');
  assert.ok(row);
  assert.equal(row.rule, 'feature-sequence');
  assert.equal(row.kind, 'desk');
  assert.equal(row.branch, null, 'no branch and no worktree — it writes no files');
  const dispatch = actions.find((a) => a.type === 'dispatch_desk_agent' && a.originRef === 'issue:500:sequence');
  assert.ok(dispatch, 'the sequencer goes out as a desk agent');
});

test('a Feature whose order was written against this membership gets nothing', async () => {
  const issues = [story(11), story(12)];
  const key = features(issues)[0]!.key;
  const { upcoming } = await full().decide(ctx(issues, { featureSequences: [sequence({ standingKey: key })] }));
  assert.equal(queued(upcoming, 'issue:500:sequence'), undefined);
});

test('a declined order is an answer, and holds the sequencer off', async () => {
  const issues = [story(11), story(12)];
  const key = features(issues)[0]!.key;
  const { upcoming } = await full().decide(
    ctx(issues, { featureSequences: [sequence({ status: 'declined', standingKey: key })] }),
  );
  assert.equal(queued(upcoming, 'issue:500:sequence'), undefined);
});

test('a declined order stops holding it off once the Feature gains a story', async () => {
  const issues = [story(11), story(12)];
  const key = features(issues)[0]!.key;
  const { upcoming } = await full().decide(
    ctx([...issues, story(13)], { featureSequences: [sequence({ status: 'declined', standingKey: key })] }),
  );
  assert.ok(queued(upcoming, 'issue:500:sequence'), 'the thing declined was an order over a set, and the set moved');
});

test('links alone runs no sequencer — every edge there was drawn by a person', async () => {
  const { upcoming } = await new RuleDispatcher({ pickup: { sequencing: 'links' } }).decide(
    ctx([story(11), story(12)]),
  );
  assert.equal(queued(upcoming, 'issue:500:sequence'), undefined);
});

test('off runs no sequencer either, which is the default', async () => {
  const { upcoming } = await new RuleDispatcher().decide(ctx([story(11), story(12)]));
  assert.equal(queued(upcoming, 'issue:500:sequence'), undefined);
});

test('the rule is in the registry and names itself', () => {
  assert.ok('feature-sequence' in DISPATCH_RULES);
  assert.equal(DISPATCH_RULES['feature-sequence'].kind, 'rule');
});

test('an accepted order holds the planner of the story it puts second', async () => {
  const issues = [story(11), story(12)];
  const { upcoming } = await full().decide(
    ctx(issues, { featureSequences: [sequence()], recentDecisions: appraisedAll(issues) }),
  );
  const held = queued(upcoming, planOrigin(12));
  assert.equal(held?.status, 'sequenced');
  assert.match(held?.reason ?? '', /waits on #11/);
  assert.equal(queued(upcoming, planOrigin(11))?.status, 'dispatching');
});

test('an unanswered order holds the story it would put second until somebody answers it', async () => {
  const issues = [story(11), story(12)];
  const { upcoming } = await full().decide(
    ctx(issues, {
      featureSequences: [sequence({ status: 'proposed', answeredBy: null, answeredAt: null })],
      recentDecisions: appraisedAll(issues),
    }),
  );
  assert.equal(queued(upcoming, planOrigin(12))?.status, 'sequenced');
  assert.equal(queued(upcoming, planOrigin(11))?.status, 'dispatching');
});

test('a declined order holds nothing', async () => {
  const issues = [story(11), story(12)];
  const { upcoming } = await full().decide(
    ctx(issues, { featureSequences: [sequence({ status: 'declined' })], recentDecisions: appraisedAll(issues) }),
  );
  assert.equal(queued(upcoming, planOrigin(12))?.status, 'dispatching');
});

test('an order is written as a set, never merged', () => {
  const store = new Store(':memory:');
  store.sequences.recordFeatureSequence({
    originRef: 'issue:500',
    status: 'proposed',
    reason: 'first',
    unsure: null,
    standingKey: 'k1',
    members: [11, 12, 13],
    edges: [
      { issue: 12, dependsOn: 11, source: 'inferred', reason: 'a' },
      { issue: 13, dependsOn: 12, source: 'inferred', reason: 'b' },
    ],
    agentId: 'a1',
    taskId: 't1',
  });
  const first = store.sequences.listFeatureSequences()[0]!;
  const answered = store.sequences.answerFeatureSequence('issue:500', 'accepted', 'adam');
  assert.equal(answered?.status, 'accepted');
  assert.equal(answered?.answeredBy, 'adam');

  store.sequences.recordFeatureSequence({
    originRef: 'issue:500',
    status: 'proposed',
    reason: 'second',
    unsure: 'the 13 → 12 edge',
    standingKey: 'k2',
    members: [11, 12],
    edges: [{ issue: 12, dependsOn: 11, source: 'inferred', reason: 'a' }],
    agentId: 'a2',
    taskId: 't2',
  });
  const second = store.sequences.listFeatureSequences()[0]!;
  assert.equal(second.edges.length, 1, 'the dropped edge is gone, not left behind');
  assert.equal(second.status, 'proposed');
  assert.equal(second.answeredBy, null, 'a new order over a different set is a new question');
  assert.equal(second.createdAt, first.createdAt, 'when it was first sequenced survives');
});

test('answering a Feature with no order is a refusal, not a row conjured to hold it', () => {
  const store = new Store(':memory:');
  assert.equal(store.sequences.answerFeatureSequence('issue:500', 'accepted', 'adam'), null);
});

test('the sequencer is shown the Feature and every open story under it', () => {
  const brief = sequenceBriefing('issue:500:sequence', [story(11), story(12), story(13, { state: 'closed' })]);
  assert.ok(brief);
  assert.match(brief, /Post-deploy watch windows/);
  assert.match(brief, /#11/);
  assert.match(brief, /#12/);
  assert.ok(!brief.includes('#13'), 'a settled story is not one to order');
});

test('a link the board already states is drawn as the board’s own', () => {
  const brief = sequenceBriefing('issue:500:sequence', [
    story(11),
    story(12, { dependsOn: [{ ...FEATURE, number: 11 }] }),
  ]);
  assert.match(brief ?? '', /The board already states/);
});

test('the story list is capped, and the dossier says how many it withheld', () => {
  const many = Array.from({ length: 45 }, (_, i) => story(100 + i));
  const brief = sequenceBriefing('issue:500:sequence', many);
  assert.ok(brief);
  assert.match(brief, /## Its 45 open stories/, 'the count is the true one, not the shown one');
  assert.match(brief, /#139/, 'the fortieth story is in it');
  assert.ok(!brief.includes('#140'), 'the forty-first is not');
  assert.match(brief, /5 of the 45 stories are not shown here/, 'and the elision is stated');
});

test('a Feature inside the cap renders exactly what it always did', () => {
  const brief = sequenceBriefing(
    'issue:500:sequence',
    Array.from({ length: 40 }, (_, i) => story(100 + i)),
  );
  assert.ok(brief);
  assert.ok(!brief.includes('not shown here'), 'nothing was dropped, so nothing is claimed to have been');
  assert.match(brief, /#139/);
});

test('nothing is appended for a caller that is not a sequencer', () => {
  assert.equal(sequenceBriefing('issue:12', [story(11), story(12)]), null);
});

function appraisedAll(issues: Issue[]) {
  return issues.flatMap((i) => spentAppraisalAttempts(i.number));
}

test('the tracker’s own links need no sequence row', () => {
  assert.deepEqual(linkEdges([story(11), story(12, { dependsOn: [{ ...FEATURE, number: 11 }] })]), [
    { issue: 12, dependsOn: 11 },
  ]);
});

test('a wave is longest path, so a story never draws above what it waits on', () => {
  const edges: FeatureSequenceEdge[] = [
    { issue: 12, dependsOn: 11, source: 'inferred', reason: null },
    { issue: 14, dependsOn: 13, source: 'inferred', reason: null },
    { issue: 14, dependsOn: 12, source: 'inferred', reason: null },
  ];
  assert.equal(waveOf(11, edges), 0);
  assert.equal(waveOf(13, edges), 0);
  assert.equal(waveOf(12, edges), 1);
  assert.equal(waveOf(14, edges), 2);
});

test('every story lands in exactly one wave, whether or not the order mentions it', () => {
  const edges: FeatureSequenceEdge[] = [{ issue: 12, dependsOn: 11, source: 'inferred', reason: null }];
  const waves = wavesOf([11, 12, 99], edges);
  assert.deepEqual(
    waves.map((w) => w.issues),
    [[11, 99], [12]],
    'a story with no edge waits on nothing and is in the first wave',
  );
});

test('the two sides of a story are direct, never transitive', () => {
  const edges: FeatureSequenceEdge[] = [
    { issue: 12, dependsOn: 11, source: 'inferred', reason: null },
    { issue: 13, dependsOn: 12, source: 'inferred', reason: null },
  ];
  assert.deepEqual(waitingOnThis(11, edges), [12]);
  assert.deepEqual(waitsOn(12, edges), [11]);
  assert.deepEqual(waitsOn(11, edges), []);
});

test('what accepting costs counts only stories still open', () => {
  const edges: FeatureSequenceEdge[] = [{ issue: 12, dependsOn: 11, source: 'inferred', reason: null }];
  assert.equal(heldByAccepting([11, 12], edges), 1);
  assert.equal(heldByAccepting([12], edges), 0);
});

test('a cycle in a stored order does not spin the display', () => {
  const edges: FeatureSequenceEdge[] = [
    { issue: 11, dependsOn: 12, source: 'inferred', reason: null },
    { issue: 12, dependsOn: 11, source: 'inferred', reason: null },
  ];
  assert.equal(typeof waveOf(11, edges), 'number');
});

function desktopDeck(): {
  call: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  store: Store;
} {
  const store = new Store(':memory:');
  store.world.setWorldBaseline({
    takenAt: NOW,
    pullRequests: [],
    issues: [story(11), story(12), story(13)],
  });
  const deps = {
    store,
    briefConfig: () => loadConfig({ dbPath: ':memory:', issueSequencing: 'full' }),
  } as unknown as Parameters<typeof buildDesktopTools>[0];
  const tools = buildDesktopTools(deps, { label: 'adam', held: null });
  return {
    store,
    call: async (name, args) => {
      const tool = tools.find((t) => t.name === name);
      assert.ok(tool, `${name} is on the desktop channel`);
      const result = await tool.handler(args);
      return { isError: result.isError === true, text: result.content[0]?.text ?? '' };
    },
  };
}

test('both sequence tools are on the desktop channel and neither is on the fleet’s', () => {
  for (const name of ['sequence_read', 'sequence_amend']) {
    assert.ok(DESKTOP_TOOL_NAMES.includes(name as never), `${name} is a desktop tool`);
    assert.ok(!MCP_TOOL_NAMES.includes(name as never), `${name} is not one the fleet can call`);
  }
  assert.ok(MCP_TOOL_NAMES.includes('sequence_submit'));
  assert.ok(!DESKTOP_TOOL_NAMES.includes('sequence_submit' as never));
});

test('a story number resolves to the Feature it hangs off', async () => {
  const deck = desktopDeck();
  const read = await deck.call('sequence_read', { issue: 12 });
  const json = JSON.parse(read.text as string) as { feature: number; order: unknown };
  assert.equal(json.feature, 500, 'an order is a statement about a Feature, not about one of its stories');
  assert.equal(json.order, null);
});

test('an amendment lands accepted, marked as the operator’s own', async () => {
  const deck = desktopDeck();
  const done = await deck.call('sequence_amend', {
    issue: 500,
    reason: 'the schema in #11 is what #12 and #13 both read',
    order: [
      { issue: 12, waitsOn: [11], why: 'reads the table' },
      { issue: 13, waitsOn: [11], why: 'reads the table' },
    ],
  });
  assert.equal(done.isError, false, done.text as string);
  const stored = deck.store.sequences.getFeatureSequence('issue:500');
  assert.equal(stored?.status, 'accepted', 'the person making it is the person who would have accepted it');
  assert.equal(stored?.answeredBy, 'adam');
  assert.deepEqual(
    stored?.edges.map((e) => e.source),
    ['operator', 'operator'],
    'never `inferred` — no agent guessed these',
  );
});

test('an empty amendment releases the order rather than being refused', async () => {
  const deck = desktopDeck();
  await deck.call('sequence_amend', {
    issue: 500,
    reason: 'first pass',
    order: [{ issue: 12, waitsOn: [11], why: 'reads the table' }],
  });
  const done = await deck.call('sequence_amend', { issue: 500, reason: 'they are independent after all', order: [] });
  assert.equal(done.isError, false, done.text as string);
  assert.deepEqual(deck.store.sequences.getFeatureSequence('issue:500')?.edges, []);
});

test('an amendment naming a story the Feature does not have is refused', async () => {
  const deck = desktopDeck();
  const done = await deck.call('sequence_amend', {
    issue: 500,
    reason: 'r',
    order: [{ issue: 12, waitsOn: [999], why: 'a' }],
  });
  assert.equal(done.isError, true);
  assert.match(done.text as string, /#999/);
});

test('a Feature the harness can see no stories under is refused, and says why', async () => {
  const deck = desktopDeck();
  const done = await deck.call('sequence_read', { issue: 4242 });
  assert.equal(done.isError, true);
  assert.match(done.text as string, /no stories under it/);
});

const E = (issue: number, dependsOn: number) => ({ issue, dependsOn });

function accepted(edges: { issue: number; dependsOn: number }[], members: number[] | null) {
  return { status: 'accepted' as const, edges, members };
}

test('an order extended to cover a new story keeps the acceptance', () => {
  const verdict = resequenceVerdict(accepted([E(12, 11)], [11, 12]), [E(12, 11), E(14, 11)], [11, 12, 14]);
  assert.equal(verdict.carry, true);
  assert.deepEqual(verdict.carry ? verdict.added : null, [14]);
});

test('a dropped edge asks again — it un-holds work the operator chose to hold', () => {
  const verdict = resequenceVerdict(accepted([E(12, 11)], [11, 12]), [E(14, 11)], [11, 12, 14]);
  assert.equal(verdict.carry, false);
});

test('a new edge between two stories they already ruled on asks again', () => {
  const verdict = resequenceVerdict(
    accepted([E(12, 11)], [11, 12, 13]),
    [E(12, 11), E(13, 12), E(14, 11)],
    [11, 12, 13, 14],
  );
  assert.equal(verdict.carry, false);
});

test('an edge lost because its story left the Feature is not held against the proposal', () => {
  const verdict = resequenceVerdict(accepted([E(12, 11), E(13, 11)], [11, 12, 13]), [E(13, 11)], [11, 13]);
  assert.equal(verdict.carry, true);
});

test('an order nobody accepted is not one to carry', () => {
  const verdict = resequenceVerdict(
    { status: 'proposed', edges: [E(12, 11)], members: [11, 12] },
    [E(12, 11), E(14, 11)],
    [11, 12, 14],
  );
  assert.equal(verdict.carry, false);
});

test('a row from before the membership column asks again rather than guessing', () => {
  const verdict = resequenceVerdict(accepted([E(12, 11)], null), [E(12, 11), E(14, 11)], [11, 12, 14]);
  assert.equal(verdict.carry, false);
});

test('a first order — nothing on file — is a proposal', () => {
  assert.equal(resequenceVerdict(null, [E(12, 11)], [11, 12]).carry, false);
});

test('the re-sequence arm is only taken for an order that stands', async () => {
  const issues = [story(11), story(12)];
  const key = features(issues)[0]!.key;
  const withNew = [...issues, story(13)];
  const { upcoming } = await full().decide(ctx(withNew, { featureSequences: [sequence({ standingKey: key })] }));
  assert.equal(queued(upcoming, 'issue:500:sequence')?.title, 'Re-sequence feature #500');

  const cold = await full().decide(ctx(withNew));
  assert.equal(queued(cold.upcoming, 'issue:500:sequence')?.title, 'Sequence feature #500');
});

test('the dossier hands the sequencer the order that stands, and marks what is new', () => {
  const brief = sequenceBriefing(
    'issue:500:sequence',
    [story(11), story(12), story(13)],
    sequence({ members: [11, 12] }),
  );
  assert.ok(brief);
  assert.match(brief, /#13 — Story 13 — \*\*new\*\*/);
  assert.ok(!/#11 — Story 11 — \*\*new\*\*/.test(brief), 'a story the order already covered is not new');
  assert.match(brief, /The order that stands — accepted/);
  assert.match(brief, /#12 waits on #11/);
});

test('a declined order is not quoted back as something to preserve', () => {
  const brief = sequenceBriefing(
    'issue:500:sequence',
    [story(11), story(12)],
    sequence({ status: 'declined', members: [11, 12] }),
  );
  assert.ok(brief);
  assert.ok(!brief.includes('The order that stands'));
  assert.ok(!brief.includes('The order proposed last time'));
});

test('a story under a feature with no order is told its siblings may be building what it names', () => {
  const issues = [story(11), story(12), story(13)];
  const note = predecessorNote(issues[1]!, issues, new Map());
  assert.match(note, /one of 3 open under Feature #500/);
  assert.match(note, /#11, #13/);
  assert.doesNotMatch(note, /#12/, 'it does not name itself as its own sibling');
  assert.match(note, /is not a gap in the ticket/);
});

test('an unanswered order names the predecessors it would hold behind, and says the agent was sent ahead of it', () => {
  const issues = [story(11), story(12)];
  const note = predecessorNote(
    issues[1]!,
    issues,
    new Map([['issue:500', sequence({ status: 'proposed', answeredBy: null, answeredAt: null })]]),
  );
  assert.match(note, /waiting on #11/);
  assert.match(note, /nobody has answered yet; you were sent ahead of it/);
  assert.match(note, /not in the checkout you are reading/);
});

test('a predecessor with an open pull request is still named — its work has not landed', () => {
  const issues = [story(11), story(12)];
  const note = predecessorNote(
    issues[1]!,
    issues,
    new Map([['issue:500', sequence({ status: 'proposed', answeredBy: null, answeredAt: null })]]),
  );
  assert.match(note, /waiting on #11/);
  assert.match(note, /not in the checkout you are reading/);
});

test('an accepted order contributes no note — it is the hold that covers that story', () => {
  const issues = [story(11), story(12)];
  const note = predecessorNote(issues[1]!, issues, new Map([['issue:500', sequence()]]));
  assert.doesNotMatch(note, /waiting on #11/);
});

test('a story with no parent, or no open siblings, is told nothing', () => {
  assert.equal(predecessorNote(story(12, { parent: undefined }), [story(12)], new Map()), '');
  assert.equal(predecessorNote(story(12), [story(12), story(11, { state: 'closed' })], new Map()), '');
});

test('the appraisal prompt carries the note, appended rather than interpolated', async () => {
  const issues = [story(11), story(12)];
  const { actions } = await full().decide(ctx(issues));
  const appraisal = actions.find((a) => a.type === 'dispatch_code_agent' && a.originRef === 'issue:12:appraisal');
  assert.ok(appraisal && 'prompt' in appraisal);
  assert.match(appraisal.prompt, /What this story may be waiting on/);
  assert.match(appraisal.prompt, /is not a gap in the ticket/);
});
