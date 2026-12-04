import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TurnOutcome } from '../src/agents/headlessTurn.js';
import { discussionRepoFolder } from '../src/discussions/discussionFile.js';
import { handleRequest, type McpTool, type ToolCallResult } from '../src/mcp/protocol.js';
import type { QuestionBrain } from '../src/sources/questionBrain.js';
import { buildModuleTools } from '../src/supervisor/module/moduleTools.js';
import { buildSupervisorTools } from '../src/supervisor/tools.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/26-source-reads.md#questions

const MODULE = -1;
const GOAL = 12;
const START = Date.parse('2026-12-04T09:00:00.000Z');

class ScriptedQuestions implements QuestionBrain {
  readonly messages: string[] = [];
  answer = 'yes';
  outcome: TurnOutcome | null = null;

  ask(message: string): Promise<TurnOutcome> {
    this.messages.push(message);
    const text = `Read them.\n\`\`\`json\n${JSON.stringify({
      answer: this.answer,
      why: 'one customer asked for scheduled exports',
      quotes: [{ text: 'can exports run every Monday?', link: 'notes/30.md#^n-0002' }],
    })}\n\`\`\``;
    return Promise.resolve(this.outcome ?? { kind: 'ok', usage: null, text });
  }
}

interface Bench {
  sys: System;
  brain: ScriptedQuestions;
  clock: { at: number };
  writeDiscussion(body: string): void;
  close(): void;
}

function bench(opts: { brain?: boolean } = {}): Bench {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-questions-'));
  const brain = new ScriptedQuestions();
  const clock = { at: START };
  const sys = buildSystem(
    loadConfig({
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      discussionsDir: join(dir, 'vault'),
    }),
    {
      worktrees: new FakeWorktreeManager(),
      projectConfigFile: join(dir, 'absent.json'),
      ...(opts.brain === false ? {} : { questionBrain: brain }),
      errorMirror: () => {},
    },
  );
  sys.supervisor.deps.now = () => new Date(clock.at);
  const folder = join(dir, 'vault', discussionRepoFolder(sys.config));
  mkdirSync(folder, { recursive: true });
  return {
    sys,
    brain,
    clock,
    writeDiscussion: (body) => writeFileSync(join(folder, '30 Exports.md'), body),
    close: () => {
      sys.store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const DISCUSSION = [
  '## Note · 2026-12-03 · operator (via the inbox) ^n-0001',
  '',
  'Private call notes: Dana at Acme wants a refund.',
  '',
  '## Note · 2026-12-03 · operator (via the inbox, shared) ^n-0002',
  '',
  'Call with a customer: can exports run every Monday?',
  '',
].join('\n');

async function call(tools: McpTool[], name: string, args: Record<string, unknown>): Promise<ToolCallResult> {
  const answer = await handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    tools,
  );
  return answer?.result as ToolCallResult;
}

function text(result: ToolCallResult): string {
  return result.content[0]?.text ?? '';
}

const moduleTools = (b: Bench) => buildModuleTools(b.sys.supervisor.deps, { goal: MODULE, wakeId: 'm' });
const goalTools = (b: Bench) => buildSupervisorTools(b.sys.supervisor.deps, { goal: GOAL, wakeId: 'g' });

const ASK = {
  read: { discussion: 30 },
  question: 'Did a customer ask for scheduled exports?',
  reason: 'size the scheduling story',
};

function answered(b: Bench) {
  return b.sys.store.supervisor.undeliveredEvents(MODULE).filter((e) => e.kind === 'question_answered');
}

test('question_ask reads shared entries only, answers by event, and answers the same question from the record', async () => {
  const b = bench();
  try {
    b.writeDiscussion(DISCUSSION);
    const asked = await call(moduleTools(b), 'question_ask', ASK);
    assert.notEqual(asked.isError, true, text(asked));
    assert.equal((JSON.parse(text(asked)) as { status: string }).status, 'asking');
    await b.sys.supervisor.deps.questions.settled();

    assert.equal(b.brain.messages.length, 1);
    assert.match(b.brain.messages[0]!, /Did a customer ask for scheduled exports\?/);
    assert.match(b.brain.messages[0]!, /can exports run every Monday/);
    assert.doesNotMatch(b.brain.messages[0]!, /Dana|refund/, 'a private inbox entry never reaches the turn');

    const events = answered(b);
    assert.equal(events.length, 1);
    assert.match(events[0]!.summary, /: yes — one customer asked for scheduled exports/);
    assert.deepEqual(events[0]!.payload['quotes'], [
      { text: 'can exports run every Monday?', link: 'notes/30.md#^n-0002' },
    ]);

    b.clock.at += 60 * 60_000;
    await call(moduleTools(b), 'question_ask', ASK);
    await b.sys.supervisor.deps.questions.settled();
    assert.equal(b.brain.messages.length, 1, 'the same question over the same items costs no turn');
    assert.equal(answered(b)[1]!.payload['fromRecord'], true);
  } finally {
    b.close();
  }
});

test('a goal asks no questions, and a personal script is never asked one', async () => {
  const b = bench();
  try {
    assert.equal(
      goalTools(b).some((t) => t.name === 'question_ask'),
      false,
    );
    b.sys.supervisor.deps.reads.library.write(
      {
        name: 'who',
        description: 'People',
        kind: 'lookup',
        args: [],
        personal: true,
        freshMinutes: 0,
        code: 'process.exit(0)',
        author: MODULE,
        reason: 'r',
      },
      new Date(START).toISOString(),
    );
    const personal = await call(moduleTools(b), 'question_ask', { ...ASK, read: { script: 'who' } });
    assert.equal(personal.isError, true);
    assert.match(text(personal), /personal script/);

    b.writeDiscussion(DISCUSSION);
    const prompted = await call(goalTools(b), 'read_register', {
      read: { discussion: 30 },
      everyMinutes: 60,
      prompt: ASK.question,
      deliver: 'wake',
      reason: 'r',
    });
    assert.match(text(prompted), /a goal asks no questions/);
  } finally {
    b.close();
  }
});

test('with no reading turn to run, or a read that cannot tell, the answer is unknown', async () => {
  const b = bench({ brain: false });
  try {
    b.writeDiscussion(DISCUSSION);
    await call(moduleTools(b), 'question_ask', ASK);
    await call(moduleTools(b), 'question_ask', { ...ASK, read: { discussion: 31 } });
    await b.sys.supervisor.deps.questions.settled();
    const events = answered(b);
    assert.equal(events.length, 2);
    assert.match(events[0]!.summary, /unknown — no reading turn can run here/);
    assert.match(events[1]!.summary, /unknown — the read answered unknown: #31 has no discussion file/);
  } finally {
    b.close();
  }
});

test('a standing read with a prompt matches on yes, once per episode, and clears only on no', async () => {
  const b = bench();
  try {
    b.writeDiscussion(DISCUSSION);
    const registered = await call(moduleTools(b), 'read_register', {
      read: { discussion: 30, sinceMinutes: 3 * 24 * 60 },
      everyMinutes: 60,
      prompt: ASK.question,
      deliver: 'wake',
      reason: 'watch for scheduling asks',
    });
    assert.notEqual(registered.isError, true, text(registered));
    const id = (JSON.parse(text(registered)) as { read: number }).read;
    assert.deepEqual(b.sys.store.reads.getStanding(id)?.condition, { kind: 'yes' });

    const tick = async () => {
      b.clock.at += 61 * 60_000;
      b.sys.supervisor.standingReads.run();
      await b.sys.supervisor.standingReads.settled();
    };
    const matched = () =>
      b.sys.store.supervisor.undeliveredEvents(MODULE).filter((e) => e.kind === 'read_matched').length;

    await tick();
    await tick();
    assert.equal(matched(), 1, 'one episode, one event');
    assert.equal(b.brain.messages.length, 1, 'the same items are answered from the record');

    b.brain.outcome = { kind: 'failed', why: 'boom', usage: null };
    b.writeDiscussion(DISCUSSION + '## Note · 2026-12-04 · operator ^n-0003\n\nmore\n');
    await tick();
    b.brain.outcome = null;
    b.writeDiscussion(DISCUSSION + '## Note · 2026-12-04 · operator ^n-0003\n\nmore again\n');
    await tick();
    assert.equal(matched(), 1, 'an unknown answer does not clear the episode');

    b.brain.answer = 'no';
    b.writeDiscussion(DISCUSSION + '## Note · 2026-12-04 · operator ^n-0003\n\nno more\n');
    await tick();
    b.brain.answer = 'yes';
    b.writeDiscussion(DISCUSSION + '## Note · 2026-12-04 · operator ^n-0003\n\nyes again\n');
    await tick();
    assert.equal(matched(), 2, 'a no clears it, and the next yes is a new episode');
  } finally {
    b.close();
  }
});
