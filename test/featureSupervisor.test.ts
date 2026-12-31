import { test } from 'node:test';
import { buildApp } from '../src/server/app.js';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../src/config/config.js';
import { EXTENSION_SLOTS } from '../src/extensions/slots.js';
import { loadExtensions } from '../src/extensions/load.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import { supervisorSection } from '../src/server/stateSupervisor.js';
import { FEATURE_TOOL_NAMES } from '../src/supervisor/feature/featureTools.js';
import { QUESTION_WAIT_MS } from '../src/supervisor/feature/features.js';
import type { TurnInput } from '../src/supervisor/brain.js';
import type { Issue } from '../src/types.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { gitRepo } from './support/gitRepo.js';
import { ScriptedBrain, type ToolCaller } from './support/scriptedBrain.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/feature-supervisor.md

const FEATURE = 50;
const GOAL = 12;
const OTHER = 13;

type Script = (input: TurnInput, call: ToolCaller) => Promise<void>;

interface Bench {
  system: System;
  brain: ScriptedBrain;
}

function build(over: Partial<Config> = {}, supervisor: Partial<Config['supervisor']> = {}): Bench {
  const brain = new ScriptedBrain();
  const base = loadConfig({ dbPath: ':memory:' });
  const system = buildSystem(
    loadConfig({ dbPath: ':memory:', ...over, supervisor: { ...base.supervisor, ...supervisor } }),
    {
      worktrees: new FakeWorktreeManager(),
      gitObserver: new FakeGitObserver(),
      supervisorBrain: brain,
      errorMirror: () => {},
    },
  );
  return { system, brain };
}

const featureRelative = {
  number: FEATURE,
  title: 'Account export',
  issueType: 'Feature',
  workItemState: 'Active',
  state: 'open' as const,
};

async function world(system: System, stories: number[] = [GOAL, OTHER]): Promise<void> {
  system.connector.inject({
    kind: 'new_issue',
    number: FEATURE,
    title: 'Account export',
    body: 'Export what an account holds.',
  });
  for (const n of stories)
    system.connector.inject({ kind: 'new_issue', number: n, title: `Story ${n}`, body: `story ${n} as written` });
  const state = await system.connector.getState();
  for (const issue of state.issues as Issue[]) {
    if (issue.number === FEATURE) issue.issueType = 'Feature';
    else {
      issue.issueType = 'User Story';
      issue.parent = featureRelative;
    }
  }
  system.store.world.setWorldBaseline(state);
}

function supervise(system: System, goal: number): void {
  system.supervisor.events.enqueue({ goal, kind: 'world', summary: `news of #${goal}`, dedupeKey: `news:${goal}` });
}

async function place(system: System): Promise<void> {
  system.supervisor.features.run();
  await system.supervisor.features.settled();
}

async function wake(system: System): Promise<void> {
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
}

/** Wakes until no supervisor has news left, so a goal's ask and its feature's answer each get a turn. */
async function wakeAll(system: System): Promise<void> {
  for (let i = 0; i < 6 && system.store.supervisor.goalsWithUndeliveredEvents().length > 0; i++) await wake(system);
}

function heard(input: TurnInput, kind: string): boolean {
  return input.message.includes(`[${kind}]`);
}

function askedIn(input: TurnInput): number | null {
  if (!heard(input, 'goal_question')) return null;
  const id = /Question (\d+) from #/.exec(input.message)?.[1];
  return id === undefined ? null : Number(id);
}

function json(result: ToolCallResult): Record<string, unknown> {
  assert.equal(result.isError === true, false, result.content[0]?.text);
  return JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>;
}

function scripted(brain: ScriptedBrain, byGoal: Record<number, Script>): void {
  brain.set(async (input, call) => {
    const script = byGoal[input.goal];
    if (script !== undefined) await script(input, call);
    else await call('hold', { reason: 'nothing to do' });
  });
}

async function placed(over: Partial<Config> = {}, supervisor: Partial<Config['supervisor']> = {}): Promise<Bench> {
  const bench = build(over, supervisor);
  await world(bench.system);
  supervise(bench.system, GOAL);
  supervise(bench.system, OTHER);
  await place(bench.system);
  return bench;
}

test('a goal under a Feature is placed under it, and the feature gets one supervisor with its own wake and tools', async () => {
  const { system, brain } = await placed();
  assert.equal(system.store.features.featureOf(GOAL)?.feature, FEATURE);
  assert.equal(system.store.features.isFeature(FEATURE), true);
  assert.deepEqual(system.store.features.goalsOf(FEATURE), [GOAL, OTHER]);
  const kinds = system.store.supervisor.undeliveredEvents(FEATURE).map((e) => e.kind);
  assert.deepEqual(kinds, ['goal_opened', 'goal_joined', 'goal_joined']);

  scripted(brain, {});
  await wakeAll(system);
  const turn = brain.turns.find((t) => t.goal === FEATURE)!;
  assert.match(turn.message, /^# Wake: feature #50/);
  assert.match(turn.message, /#12 Story 12/);
  assert.deepEqual(
    turn.tools.map((t) => t.name),
    [...FEATURE_TOOL_NAMES],
  );
  for (const forbidden of ['menu_pick', 'run_agent', 'goal_read', 'proof_plan_write', 'verdict_propose'])
    assert.ok(!turn.tools.some((t) => t.name === forbidden), `a feature supervisor is never served ${forbidden}`);

  const section = supervisorSection(system.store, system.config);
  assert.deepEqual(
    section.features.map((f) => f.goal),
    [FEATURE],
  );
  assert.ok(!section.supervisors.some((s) => s.goal === FEATURE), 'a feature is not listed as a goal');
});

test('a feature supervisor hears only its own kinds of news', async () => {
  const { system } = await placed();
  const before = system.store.supervisor.undeliveredEvents(FEATURE).length;
  assert.equal(
    system.supervisor.events.enqueue({ goal: FEATURE, kind: 'agent_finished', summary: 'a worker ended' }),
    false,
  );
  assert.equal(system.store.supervisor.undeliveredEvents(FEATURE).length, before);
});

test('a goal’s question goes to its feature first, and the feature’s answer reaches the goal', async () => {
  const { system, brain } = await placed();
  let question = 0;
  scripted(brain, {
    [GOAL]: async (input, call) => {
      if (heard(input, 'feature_answered')) return void (await call('hold', { reason: 'answered' }));
      const asked = json(
        await call('ask_operator', {
          prompt: 'Empty export: empty file?',
          reason: 'ticket silent',
          situation: 'The ticket leaves this open.',
          expected: 'Pick one',
        }),
      );
      question = asked.question as number;
    },
    [FEATURE]: async (input, call) => {
      const asked = askedIn(input);
      if (asked === null) return void (await call('hold', { reason: 'nothing asked' }));
      assert.match(input.message, /Question \d+ from #12: Empty export: empty file\?/);
      json(
        await call('answer_question', {
          basis: [{ from: 'judgement', quote: 'nothing written says it' }],
          question: asked,
          answer: 'Yes, an empty file',
          reason: 'notes say so',
        }),
      );
    },
  });
  await wakeAll(system);

  assert.ok(question > 0);
  assert.equal(system.store.escalations.listOpenEscalations().length, 0, 'no card reached the operator');
  assert.equal(system.store.features.question(question)?.status, 'answered');
  const goalTurns = brain.turns.filter((t) => t.goal === GOAL);
  assert.match(
    goalTurns.at(-1)!.message,
    /\[feature_answered\] feature #50 answered "Empty export: empty file\?": Yes, an empty file/,
  );
});

test('a question the feature passes on is the goal’s card; the operator’s answer reaches the goal and the feature', async () => {
  const { system, brain } = await placed();
  scripted(brain, {
    [GOAL]: async (input, call) => {
      if (heard(input, 'goal_opened'))
        await call('ask_operator', {
          prompt: 'Ship on Friday?',
          options: ['Yes', 'No'],
          recommend: 'No',
          recommend_why: 'the payments freeze runs until Monday',
          reason: 'timing',
          situation: 'The ticket leaves this open.',
          expected: 'Pick one',
        });
      else await call('hold', { reason: 'waiting' });
    },
    [FEATURE]: async (input, call) => {
      const asked = askedIn(input);
      if (asked !== null)
        json(
          await call('forward_question', {
            question: asked,
            note: 'no date in the notes',
            gap: { label: 'decision', line: 'no ship date was decided' },
            reason: 'not mine',
          }),
        );
      else await call('hold', { reason: 'nothing' });
    },
  });
  await wakeAll(system);

  const [card] = system.store.escalations.listOpenEscalations();
  assert.ok(card);
  assert.equal(card.context.originRef, 'issue:12');
  assert.deepEqual(card.context.supervisor, { goal: GOAL, kind: 'card' });
  assert.equal(card.context.feature, FEATURE);
  assert.match(card.prompt, /From the supervisor of feature #50: no date in the notes/);
  assert.equal(card.context.situation, 'The ticket leaves this open.', 'the asker’s brief survives the pass-on');
  assert.equal(card.context.expected, 'Pick one');
  assert.equal(card.context.recommend, 'No');
  assert.equal(card.context.recommendWhy, 'the payments freeze runs until Monday', 'the why travels with the pick');
  assert.doesNotMatch(card.prompt, /\(recommended\)/, 'the buttons are the options list');

  system.escalations.answer(card.id, 'No');
  const goalHeard = system.store.supervisor.undeliveredEvents(GOAL).find((e) => e.kind === 'operator_answered');
  const featureHeard = system.store.supervisor.undeliveredEvents(FEATURE).find((e) => e.kind === 'operator_answered');
  assert.match(goalHeard?.summary ?? '', /card answered: No/);
  assert.match(featureHeard?.summary ?? '', /#12's question "Ship on Friday\?" answered: No/);
});

test('a question left open when the feature’s turn ends, or too long, or with no live feature, reaches the operator', async () => {
  const { system, brain } = await placed();
  scripted(brain, {
    [GOAL]: async (input, call) => {
      if (heard(input, 'goal_opened'))
        await call('ask_operator', {
          prompt: 'Which currency?',
          reason: 'ticket silent',
          situation: 'The ticket leaves this open.',
          expected: 'Pick one',
        });
      else await call('hold', { reason: 'waiting' });
    },
  });
  await wakeAll(system);
  const [card] = system.store.escalations.listOpenEscalations();
  assert.equal(card?.context.feature, FEATURE, 'the turn that held without answering passed it on');
  assert.ok(
    system.store.supervisor
      .listFeed({ limit: 50, goal: GOAL })
      .some((r) => /its turn ended without an answer/.test(r.text)),
  );

  const stale = system.store.features.ask({
    feature: FEATURE,
    goal: OTHER,
    prompt: 'Stale?',
    options: null,
    recommend: null,
    reason: 'r',
  });
  system.supervisor.deps.now = () => new Date(Date.now() + QUESTION_WAIT_MS + 60_000);
  await place(system);
  assert.equal(system.store.features.question(stale.id)?.status, 'forwarded');
});

test('a goal holds at most three open cards and questions to its feature together', async () => {
  const { system, brain } = await placed();
  const results: boolean[] = [];
  scripted(brain, {
    [GOAL]: async (_input, call) => {
      for (const n of [1, 2, 3, 4])
        results.push(
          (
            await call('ask_operator', {
              prompt: `Q${n}?`,
              reason: 'r',
              situation: 'The ticket leaves this open.',
              expected: 'Pick one',
            })
          ).isError !== true,
        );
    },
  });
  system.supervisor.desk.run();
  await system.supervisor.desk.settled();
  assert.deepEqual(results.slice(0, 4), [true, true, true, false]);
});

test('the feature’s notes reach every goal’s wake, and a change wakes them with a feature_note', async () => {
  const { system, brain } = await placed();
  scripted(brain, {
    [FEATURE]: async (input, call) => {
      if (heard(input, 'goal_opened'))
        json(
          await call('notes_write', { notes: 'Exports are CSV only (Priya call, 2 Dec).', reason: 'from the call' }),
        );
      else await call('hold', { reason: 'nothing' });
    },
  });
  await wake(system);
  await wakeAll(system);
  const told = brain.turns.filter((t) => t.goal === GOAL).find((t) => heard(t, 'feature_note'));
  assert.ok(told, 'the goal was woken with the change');
  assert.match(told.message, /## Your feature: #50[\s\S]*Exports are CSV only/);
});

test('a goal’s wake carries its feature’s ticket as the world reads it, beside the notes', async () => {
  const { system, brain } = await placed();
  scripted(brain, {});
  await wakeAll(system);
  const turn = brain.turns.find((t) => t.goal === GOAL);
  assert.ok(turn, 'the goal was woken');
  assert.match(
    turn.message,
    /## Your feature: #50[\s\S]*### The ticket\n\nAccount export\n\nExport what an account holds\.[\s\S]*### Its supervisor’s notes/,
  );
});

test('an edit to the feature’s ticket wakes every live goal under it, once, with the ticket fresh', async () => {
  const { system, brain } = await placed();
  scripted(brain, {});
  await wakeAll(system);
  const baseline = system.store.world.getWorldBaseline()!;
  const feature = baseline.issues.find((i) => i.number === FEATURE)!;
  feature.body = 'Export what an account holds, as CSV.';
  system.store.world.setWorldBaseline(baseline);
  const events = [
    { id: 'we9', kind: 'issue_edited' as const, ref: `issue:${FEATURE}`, summary: 'Issue #50 edited', createdAt: '' },
  ];
  system.harness.emit('world:events', { events });
  system.harness.emit('cycle:end', { cycleId: 'c1' } as never);
  system.harness.emit('world:events', { events });
  system.harness.emit('cycle:end', { cycleId: 'c2' } as never);
  for (const goal of [GOAL, OTHER]) {
    const notes = system.store.supervisor.undeliveredEvents(goal).filter((e) => e.kind === 'feature_note');
    assert.equal(notes.length, 1, `#${goal} told once`);
  }
  assert.equal(system.store.supervisor.undeliveredEvents(FEATURE).filter((e) => e.kind === 'world').length, 1);
  await wakeAll(system);
  const told = brain.turns.find((t) => t.goal === GOAL && heard(t, 'feature_note'))!;
  assert.match(told.message, /Export what an account holds, as CSV\./);
});

test('an edit to a ticket expires no hold: it is not among the signals on its ref', () => {
  const { system } = build();
  system.store.world.recordWorldEvents([
    { kind: 'issue_edited', ref: 'issue:12', summary: 'Issue #12 edited' },
    { kind: 'issue_linked', ref: 'issue:12', summary: 'Issue #12 linked to PR #41' },
  ]);
  assert.deepEqual(
    system.store.world.listWorldEventsSince('', ['issue:12']).map((e) => e.kind),
    ['issue_linked'],
  );
});

test('a feature supervisor’s wakes are budgeted by supervisor.featureWakesPerHour', async () => {
  const { system, brain } = await placed({}, { featureWakesPerHour: 1 });
  scripted(brain, {});
  await wakeAll(system);
  system.supervisor.events.enqueue({ goal: FEATURE, kind: 'timer', summary: 'look again', dedupeKey: 'again' });
  await wake(system);
  assert.equal(brain.turns.filter((t) => t.goal === FEATURE).length, 1);
  assert.ok(
    system.store.supervisor
      .listFeed({ limit: 50, goal: FEATURE })
      .some((r) => /has had its 1 wakes this hour/.test(r.text)),
  );
});

test('with supervisor.feature off no feature supervisor is born and a question is a card at once', async () => {
  const { system, brain } = await placed({}, { feature: false });
  assert.equal(system.store.features.isFeature(FEATURE), false);
  scripted(brain, {
    [GOAL]: async (_i, call) =>
      void json(
        await call('ask_operator', {
          prompt: 'Now?',
          reason: 'r',
          situation: 'The ticket leaves this open.',
          expected: 'Pick one',
        }),
      ),
  });
  await wake(system);
  assert.equal(system.store.escalations.listOpenEscalations().length, 1);
});

test('with supervisor.feature turned off, a feature supervisor already born hears nothing more', async () => {
  const { system, brain } = await placed();
  scripted(brain, {});
  await wakeAll(system);
  assert.equal(brain.turns.filter((t) => t.goal === FEATURE).length, 1);
  const enqueued = (kind: 'world' | 'timer', key: string) =>
    system.supervisor.events.enqueue({ goal: FEATURE, kind, summary: key, dedupeKey: key });

  assert.equal(enqueued('world', 'before'), true);
  system.config.supervisor.feature = false;
  assert.equal(enqueued('world', 'comment'), false);
  assert.equal(enqueued('timer', 'look again'), false);
  assert.deepEqual(
    system.store.supervisor.undeliveredEvents(FEATURE).map((e) => e.dedupeKey),
    ['before'],
  );
  await wake(system);
  assert.equal(brain.turns.filter((t) => t.goal === FEATURE).length, 1);
  assert.notEqual(system.store.supervisor.get(FEATURE), null);
});

test('a suggested change changes nothing until accepted; accepted, the description is replaced and a comment says why', async () => {
  const { system, brain } = await placed();
  scripted(brain, {
    [FEATURE]: async (input, call) => {
      if (!heard(input, 'goal_opened')) return void (await call('hold', { reason: 'x' }));
      json(
        await call('suggest_change', {
          story: GOAL,
          description: 'story 12, with an empty file for an empty account',
          source: 'Priya call, 2 Dec',
          reason: 'the customer asked',
        }),
      );
      const outside = await call('suggest_change', { story: 99, description: 'x', source: 's', reason: 'r' });
      assert.equal(outside.isError, true, 'a story outside the feature is refused');
    },
  });
  await wake(system);
  const card = system.store.escalations
    .listOpenEscalations()
    .find((e) => (e.context.supervisor as { kind?: string }).kind === 'story_change')!;
  assert.ok(card);
  assert.deepEqual(card.context.options, ['Accept', 'Decline']);
  const unchanged = (await system.connector.getState()).issues.find((i) => i.number === GOAL)!;
  assert.equal(unchanged.body, 'story 12 as written');

  system.escalations.answer(card.id, 'Accept');
  for (
    let i = 0;
    i < 20 && !system.store.supervisor.undeliveredEvents(FEATURE).some((e) => e.payload.outcome === 'applied');
    i++
  )
    await new Promise((r) => setTimeout(r, 5));
  const after = (await system.connector.getState()).issues.find((i) => i.number === GOAL)!;
  assert.equal(after.body, 'story 12, with an empty file for an empty account');
  const comments = await system.connector.listIssueComments(GOAL, null);
  assert.match(comments.at(-1)?.body ?? '', /Why: the customer asked[\s\S]*Source: Priya call, 2 Dec/);
});

test('a declined change, or one whose story changed since, writes nothing', async () => {
  const { system } = await placed();
  const raise = (story: number, before: string): string =>
    system.escalations.create({
      type: 'answer_question',
      prompt: 'Change?',
      context: {
        supervisor: { goal: FEATURE, kind: 'story_change' },
        options: ['Accept', 'Decline'],
        change: { story, type: 'User Story', before, description: 'new text', source: 's', reason: 'r' },
      },
    }).id;
  system.escalations.answer(raise(GOAL, 'story 12 as written'), 'Decline');
  system.escalations.answer(raise(OTHER, 'an older description'), 'Accept');
  for (let i = 0; i < 20 && !system.store.supervisor.undeliveredEvents(FEATURE).some((e) => e.payload.outcome); i++)
    await new Promise((r) => setTimeout(r, 5));
  const issues = (await system.connector.getState()).issues;
  assert.equal(issues.find((i) => i.number === GOAL)?.body, 'story 12 as written');
  assert.equal(issues.find((i) => i.number === OTHER)?.body, 'story 13 as written');
  assert.ok(system.store.supervisor.undeliveredEvents(FEATURE).some((e) => e.payload.outcome === 'not_applied'));
});

async function outcome(system: System): Promise<void> {
  for (let i = 0; i < 20 && !system.store.supervisor.undeliveredEvents(FEATURE).some((e) => e.payload.outcome); i++)
    await new Promise((r) => setTimeout(r, 5));
}

test('a change to the feature’s own ticket, or to a story’s title, is suggested and written the same way', async () => {
  const { system, brain } = await placed();
  const refused: string[] = [];
  scripted(brain, {
    [FEATURE]: async (input, call) => {
      if (!heard(input, 'goal_opened')) return void (await call('hold', { reason: 'x' }));
      json(
        await call('suggest_change', {
          story: FEATURE,
          title: 'Account export, CSV and JSON',
          description: 'Export what an account holds, as CSV or JSON.',
          source: 'Priya call, 2 Dec',
          reason: 'the customer asked for JSON',
        }),
      );
      for (const args of [
        { story: GOAL, source: 's', reason: 'r' },
        { story: GOAL, acceptanceCriteria: 'done when', source: 's', reason: 'r' },
        { story: GOAL, title: 'Story 12', source: 's', reason: 'r' },
      ]) {
        const result = await call('suggest_change', args);
        assert.equal(result.isError, true);
        refused.push(JSON.stringify(result.content));
      }
    },
  });
  await wake(system);
  assert.match(refused[0]!, /at least one of title, description and acceptanceCriteria/);
  assert.match(
    refused[1]!,
    /keeps no acceptance criteria field/,
    'a field the tracker lacks is never put to the operator',
  );
  assert.match(refused[2]!, /already reads that way/);
  const card = system.store.escalations
    .listOpenEscalations()
    .find((e) => (e.context.supervisor as { kind?: string }).kind === 'story_change')!;
  assert.match(
    card.prompt,
    /^Change the title and description of feature #50 \(Account export\), the feature’s own ticket\?/,
  );
  assert.match(card.prompt, /Proposed title:\n\nAccount export, CSV and JSON/);

  system.escalations.answer(card.id, 'Accept');
  await outcome(system);
  const feature = (await system.connector.getState()).issues.find((i) => i.number === FEATURE)!;
  assert.equal(feature.title, 'Account export, CSV and JSON');
  assert.equal(feature.body, 'Export what an account holds, as CSV or JSON.');
  const comments = await system.connector.listIssueComments(FEATURE, null);
  assert.match(comments.at(-1)?.body ?? '', /^The title and description were updated/);
});

test('an accepted change is not written over a title that changed since it was suggested', async () => {
  const { system } = await placed();
  const id = system.escalations.create({
    type: 'answer_question',
    prompt: 'Change?',
    context: {
      supervisor: { goal: FEATURE, kind: 'story_change' },
      options: ['Accept', 'Decline'],
      change: {
        story: GOAL,
        type: 'User Story',
        before: 'story 12 as written',
        beforeTitle: 'An older title',
        title: 'A new title',
        source: 's',
        reason: 'r',
      },
    },
  }).id;
  system.escalations.answer(id, 'Accept');
  await outcome(system);
  const story = (await system.connector.getState()).issues.find((i) => i.number === GOAL)!;
  assert.equal(story.title, 'Story 12');
  const told = system.store.supervisor.undeliveredEvents(FEATURE).find((e) => e.payload.outcome === 'not_applied');
  assert.match(told?.summary ?? '', /title changed since the suggestion/);
});

test('an inbox entry on a story reaches its feature supervisor only once it is shared', async () => {
  const root = mkdtempSync(join(tmpdir(), 'feature-inbox-'));
  const { system } = await placed({ discussionsDir: join(root, 'notes') });
  const added = system.discussions.add(
    { number: GOAL, title: 'Story 12', kind: 'story' },
    { kind: 'note', body: 'Priya: an empty account should still get a file', author: 'operator (via the inbox)' },
  );
  assert.ok(added.ok);
  const inboxEvents = () => system.store.supervisor.undeliveredEvents(FEATURE).filter((e) => e.kind === 'inbox_shared');
  assert.equal(inboxEvents().length, 0, 'a private entry reaches no supervisor');

  const shared = system.discussions.share(GOAL, added.entry.id!);
  assert.ok(shared.ok);
  for (let i = 0; i < 20 && inboxEvents().length === 0; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(inboxEvents().length, 1);
  assert.equal(inboxEvents()[0]!.payload.story, GOAL);
});

async function extensionBench(
  source: string | null,
  featureExtension = true,
): Promise<{ system: System; logged: string[] }> {
  const repoRoot = gitRepo();
  if (source !== null) writeFileSync(join(repoRoot, 'ext.mjs'), source);
  const config = loadConfig({
    dbPath: ':memory:',
    repoRoot,
    extensions: source === null ? [] : ['ext.mjs'],
    supervisor: { ...loadConfig({}).supervisor, featureExtension },
  });
  const logged: string[] = [];
  const system = buildSystem(config, {
    extensions: await loadExtensions({ paths: config.extensions, book: EXTENSION_SLOTS }),
    worktrees: new FakeWorktreeManager(),
    gitObserver: new FakeGitObserver(),
    projectConfigFile: join(repoRoot, 'absent.json'),
    supervisorBrain: new ScriptedBrain(),
    errorMirror: (entry) => logged.push(entry.message),
  });
  return { system, logged };
}

const extension = (body: string): string =>
  `export default { apiVersion: 1, name: 'features', slots: { featureOf(input) { ${body} } } };`;

test('with supervisor.featureExtension the project’s extension says which feature an item belongs to', async () => {
  const { system } = await extensionBench(extension('return { feature: input.item.number === 12 ? 77 : null };'));
  await world(system);
  supervise(system, GOAL);
  supervise(system, OTHER);
  await place(system);
  assert.equal(system.store.features.featureOf(GOAL)?.feature, 77);
  assert.equal(system.store.features.featureOf(OTHER)?.feature, null, 'the extension’s null stands over the parent');
});

test('opted out, a loaded extension is not asked; one that throws or answers wrongly leaves the goal unplaced', async () => {
  const optedOut = await extensionBench(extension('return { feature: 77 };'), false);
  await world(optedOut.system);
  supervise(optedOut.system, GOAL);
  await place(optedOut.system);
  assert.equal(optedOut.system.store.features.featureOf(GOAL)?.feature, FEATURE);

  for (const body of ["throw new Error('down');", "return { feature: 'billing' };"]) {
    const { system, logged } = await extensionBench(extension(body));
    await world(system);
    supervise(system, GOAL);
    await place(system);
    assert.equal(system.store.features.featureOf(GOAL), undefined);
    assert.ok(logged.some((m) => /could not say which feature #12 belongs to/.test(m)));
  }
});

test('opted in with no extension filling featureOf, the harness refuses to start', async () => {
  await assert.rejects(
    extensionBench(null),
    /supervisor\.featureExtension" is set and no extension fills the "featureOf" slot/,
  );
});

test('the operator corrects a feature’s notes from the cockpit: its goals are told, and so is the feature', async () => {
  const { system, brain } = await placed({ auth: { enabled: false } as never });
  scripted(brain, {});
  await wakeAll(system);
  const { app } = await buildApp(system);
  const put = (key: number, body: unknown) =>
    app.inject({ method: 'PUT', url: `/api/supervisor/${key}/notes`, payload: body as Record<string, unknown> });

  assert.equal((await put(GOAL, { notes: 'x' })).statusCode, 404, 'a goal is not a boss');
  assert.equal((await put(FEATURE, { notes: 'x'.repeat(4001) })).statusCode, 400);

  const ok = await put(FEATURE, { notes: 'Exports are CSV only.', reason: 'Priya decided' });
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(ok.json(), { written: true, told: [GOAL, OTHER] });
  assert.equal(system.store.supervisor.get(FEATURE)?.notes, 'Exports are CSV only.');
  const again = await put(FEATURE, { notes: 'Exports are CSV only.' });
  assert.deepEqual(again.json(), { written: false, told: [] }, 'the same notes wake no one');

  await wakeAll(system);
  const goalTurn = brain.turns.find((t) => t.goal === GOAL && heard(t, 'feature_note'))!;
  assert.match(goalTurn.message, /corrected by the operator: Priya decided/);
  assert.match(goalTurn.message, /Exports are CSV only/);
  const own = brain.turns.find((t) => t.goal === FEATURE && heard(t, 'notes_corrected'));
  assert.ok(own, 'the feature hears its notes were corrected');
  assert.ok(
    system.store.supervisor
      .listFeed({ limit: 50, goal: FEATURE })
      .some((r) => r.text === 'notes corrected by the operator: Priya decided'),
  );
  await app.close();
});

test('a feature writes its case for the ranking, and an unchanged case is not written again', async () => {
  const { system, brain } = await placed();
  const results: Record<string, unknown>[] = [];
  scripted(brain, {
    [FEATURE]: async (input, call) => {
      if (!heard(input, 'goal_opened')) return void (await call('hold', { reason: 'nothing' }));
      const text = 'Blocks the Acme renewal on Friday (renewal ticket #88).';
      results.push(json(await call('case_write', { case: text, reason: 'renewal date set' })));
      results.push(json(await call('case_write', { case: text, reason: 'again' })));
    },
  });
  await wake(system);
  assert.deepEqual(
    results.map((r) => r.written),
    [true, false],
  );
  assert.match(system.store.supervisor.getCase(FEATURE)?.text ?? '', /Acme renewal/);
  assert.ok(FEATURE_TOOL_NAMES.includes('case_write'));
});

test('a question the goal marks for the operator only cannot be answered by its feature, and reaches the operator', async () => {
  const { system, brain } = await placed();
  let refused = '';
  scripted(brain, {
    [GOAL]: async (input, call) => {
      if (heard(input, 'goal_opened'))
        json(
          await call('ask_operator', {
            prompt: 'Release the stranded work in slot issue-35704?',
            reason: 'only the operator can decide what happens to it',
            situation: 'A slot holds uncommitted work nobody owns.',
            expected: 'Say what happens to it',
            operator_only: true,
          }),
        );
      else await call('hold', { reason: 'waiting' });
    },
    [FEATURE]: async (input, call) => {
      const asked = askedIn(input);
      if (asked === null) return void (await call('hold', { reason: 'nothing' }));
      assert.match(input.message, /Only the operator can settle it/);
      const answer = await call('answer_question', {
        basis: [{ from: 'judgement', quote: 'nothing written says it' }],
        question: asked,
        answer: 'keep waiting',
        reason: 'unsure',
      });
      assert.equal(answer.isError, true);
      refused = answer.content[0]?.text ?? '';
      json(
        await call('forward_question', {
          question: asked,
          note: 'not ours to decide',
          gap: { label: 'decision', line: 'nobody decided whose work it is' },
          reason: 'only the operator',
        }),
      );
    },
  });
  await wakeAll(system);

  assert.match(refused, /only the operator can settle question \d+: pass it on with forward_question/);
  const [card] = system.store.escalations.listOpenEscalations();
  assert.ok(card, 'the question is a card for the operator');
  assert.deepEqual(card.context.supervisor, { goal: GOAL, kind: 'card' });
  assert.match(card.prompt, /Release the stranded work/);
});
