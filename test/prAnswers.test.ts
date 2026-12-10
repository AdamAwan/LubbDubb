import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSystem, type System } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { findTask } from './support/tasks.js';
import { AUTOMATION_NOTE, HUMAN_NOTE, renderPrFooter } from '../src/pr/prFooter.js';
import { composeDescribedBody, descriptionInBody } from '../src/pr/prDescription.js';
import { renderPlanBlock } from '../src/pr/prPlanBlock.js';
import { prsOwedAnswers, renderAnswersBlock } from '../src/pr/prAnswers.js';
import { withAnswersBlock, withoutAnswersBlock } from '../src/pr/prAnswersBlock.js';
import { answersBlockFor } from '../src/pr/prAnswersDesk.js';
import { PrDescriptionDesk } from '../src/pr/prDescriptionDesk.js';
import type { ActionSink, SendResult } from '../src/sink/actionSink.js';
import type { PrAnswers, PullRequest, WorldSnapshot } from '../src/types.js';

// → docs/spec/41-answers-on-a-pull-request.md

const HEAD = 'a1b2c3d4e5f6';
const NEXT = 'f6e5d4c3b2a1';

function systemWith(prAnswers?: { enabled: boolean; skill: string }): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-answers-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      userId: 'operator',
      maxConcurrentAgents: 10,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      ...(prAnswers ? { prAnswers } : {}),
    }),
    { gitObserver: new FakeGitObserver(), worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
}

async function callTool(
  system: System,
  originRef: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; text: string }> {
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: `Work ${originRef}`,
    prompt: 'do it',
    branch: 'tool-test',
    originRef,
  });
  const agent = system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
  const session = system.mcp.session(agent.id);
  assert.ok(session, 'a spawned agent has a live MCP credential');
  const result = (await session.call('pr_answers', args)) as { isError?: boolean; content: { text?: string }[] };
  return { isError: result.isError === true, text: result.content[0]?.text ?? '' };
}

const ANSWERS = {
  askedFor: { answer: 'Yes: the login race the ticket names.', restsOn: 'src/auth/login.ts' },
  undone: { answer: 'Nothing: no migration, nothing sent out. A revert undoes it.', restsOn: 'the diff' },
  missing: { unknown: 'The diff has no test and the ticket names none to compare.' },
  reach: { answer: 'Tiny — one screen.', restsOn: 'web/src/Login.tsx' },
};

function bodiesOf(system: System): Map<number, string> {
  const bodies = new Map<number, string>();
  const send = system.connector.setPullBody.bind(system.connector);
  system.connector.setPullBody = (input) => {
    bodies.set(input.prNumber, input.body);
    return send(input);
  };
  return bodies;
}

function openPersonPr(system: System, body: string): void {
  system.connector.inject({
    kind: 'new_pr',
    number: 7,
    title: 'Fix the login race',
    branch: 'fix/login-race',
    headSha: HEAD,
    viewerAuthored: true,
  });
  system.connector.inject({ kind: 'pr_body_edited', prNumber: 7, body });
}

test('a pull request a person opened and the fleet watches is answered under their text, once per head', async () => {
  const system = systemWith();
  try {
    const bodies = bodiesOf(system);
    openPersonPr(system, 'Fixes the race where two tabs log in at once.');
    await system.harness.runCycle('manual');

    const task = findTask(system.store, (t) => t.originRef === `pr:7:answers:${HEAD}`);
    assert.ok(task, 'a described, watched pull request gets one answers agent');
    assert.equal(task!.rule, 'pr-answers');
    assert.match(task!.prompt, /lubbdubb-pr-answers/, 'the project skill is named');

    const stray = await callTool(system, 'pr:7:review', ANSWERS);
    assert.equal(stray.isError, true, 'refused outside its own dispatch');
    const unfounded = await callTool(system, `pr:7:answers:${HEAD}`, {
      ...ANSWERS,
      reach: { answer: 'Everywhere.' },
    });
    assert.equal(unfounded.isError, true, 'an answer without what it rests on is refused');
    assert.equal(system.store.prReviews.answersOf(7), null, 'and nothing was recorded');

    const reported = await callTool(system, `pr:7:answers:${HEAD}`, ANSWERS);
    assert.equal(reported.isError, false, reported.text);

    await system.harness.runCycle('manual');
    const body = bodies.get(7)!;
    assert.match(body, /^Fixes the race where two tabs log in at once\./, 'their text is left first and whole');
    assert.match(body, /<!-- lubbdubb:answers -->[\s\S]*<!-- \/lubbdubb:answers -->$/, 'the block is at the end');
    assert.match(body, /What’s missing\?\*\* \*\*Unknown\*\* — The diff has no test/, 'unknown is drawn as unknown');
    assert.match(body, /Rests on: web\/src\/Login\.tsx/);

    const tasks = system.store.tasks.listTasks().filter((t) => t.rule === 'pr-answers').length;
    await system.harness.runCycle('manual');
    assert.equal(
      system.store.tasks.listTasks().filter((t) => t.rule === 'pr-answers').length,
      tasks,
      'an answered head is not answered again',
    );

    system.connector.inject({ kind: 'pr_pushed', prNumber: 7, headSha: NEXT });
    for (const t of system.store.tasks.listTasks().filter((x) => x.originRef?.startsWith('pr:7:answers:')))
      system.store.tasks.updateTask(t.id, { status: 'done' });
    await system.harness.runCycle('manual');
    assert.ok(
      findTask(system.store, (t) => t.originRef === `pr:7:answers:${NEXT}`),
      'a new head commit is answered again',
    );
    await callTool(system, `pr:7:answers:${NEXT}`, {
      ...ANSWERS,
      reach: { answer: 'Two screens.', restsOn: 'the diff' },
    });
    await system.harness.runCycle('manual');
    const replaced = bodies.get(7)!;
    assert.equal(replaced.split('<!-- lubbdubb:answers -->').length, 2, 'one block, replaced and never appended');
    assert.match(replaced, /Two screens\./);
    assert.match(replaced, /^Fixes the race where two tabs log in at once\./);
  } finally {
    system.store.close();
  }
});

test('an undescribed pull request is owed no answers', async () => {
  const system = systemWith();
  try {
    openPersonPr(system, '');
    await system.harness.runCycle('manual');
    assert.equal(
      findTask(system.store, (t) => t.rule === 'pr-answers'),
      undefined,
    );
  } finally {
    system.store.close();
  }
});

test('with prAnswers.enabled off nothing is dispatched and the body is unchanged', async () => {
  const system = systemWith({ enabled: false, skill: 'lubbdubb-pr-answers' });
  try {
    const bodies = bodiesOf(system);
    openPersonPr(system, 'Fixes the race.');
    await system.harness.runCycle('manual');
    assert.equal(
      findTask(system.store, (t) => t.rule === 'pr-answers'),
      undefined,
    );
    system.store.prReviews.recordAnswers({
      prNumber: 7,
      headSha: HEAD,
      answers: record().answers,
      lookAt: [],
      agentId: null,
    });
    await system.harness.runCycle('manual');
    assert.equal(bodies.get(7), undefined, 'nothing was written onto it');
  } finally {
    system.store.close();
  }
});

function record(): Pick<PrAnswers, 'headSha' | 'answers' | 'lookAt'> {
  return {
    headSha: HEAD,
    lookAt: [],
    answers: {
      'asked-for': { kind: 'answer', answer: 'Yes.', restsOn: 'the plan' },
      undone: { kind: 'answer', answer: 'Nothing.', restsOn: 'the diff' },
      missing: { kind: 'unknown', why: 'No ticket to compare.' },
      reach: { kind: 'answer', answer: 'Tiny.', restsOn: 'one file' },
    },
  };
}

const TAIL = renderPrFooter({ issueNumber: 182, issueTitle: 'Ticket sync', position: 1, total: 1 });

test('on a pull request the harness opened the block sits inside the footer and is never read as a description', () => {
  const described = composeDescribedBody('The cursor is read back at startup.', TAIL);
  const body = withAnswersBlock(described, renderAnswersBlock(record()));

  const human = body.indexOf(HUMAN_NOTE);
  const block = body.indexOf('<!-- lubbdubb:answers -->');
  const robot = body.indexOf(AUTOMATION_NOTE);
  assert.ok(human < block && block < robot, 'under the human mark, above the automation note');
  assert.equal(descriptionInBody(body, TAIL), 'The cursor is read back at startup.');
  assert.equal(withoutAnswersBlock(body), described, 'taking the block out gives back what was composed');
  assert.equal(withAnswersBlock(body, renderAnswersBlock(record())), body, 'putting it back is idempotent');

  assert.equal(descriptionInBody(withAnswersBlock(TAIL, renderAnswersBlock(record())), TAIL), null);
});

test('only a described pull request is owed answers, and only on a head it has none for', () => {
  const pr = (number: number, body: string, headSha = HEAD): PullRequest => ({
    id: `pr${number}`,
    number,
    title: 't',
    branch: `issue/182/${number}`,
    ciStatus: 'pending',
    unresolvedComments: [],
    state: 'open',
    headSha,
    body,
  });
  const plan = renderPlanBlock({ diagnosis: 'Restarts replay.' }, {
    title: 'cursor',
    acceptance: null,
    scope: null,
  } as never)!;
  const owed = prsOwedAnswers({
    pullRequests: [
      pr(1, `${plan}\n\n${TAIL}`),
      pr(2, composeDescribedBody('Described.', TAIL)),
      pr(3, `${plan}\n\n${TAIL}`),
      pr(4, 'A person wrote this.'),
      pr(5, 'Answered already.'),
    ],
    issues: [],
    answeredHeads: new Map([[5, HEAD]]),
    bodiesOnRecord: [1, 2, 3].map((n) => ({ prNumber: n, originRef: `issue:182:part:${n}`, tail: TAIL })),
    owed: new Set([3]),
  });
  assert.deepEqual(
    owed.map((o) => [o.prNumber, o.partOrigin]),
    [
      [2, 'issue:182:part:2'],
      [3, 'issue:182:part:3'],
      [4, null],
    ],
    'the plan block alone is not a description; one written and not yet pushed is',
  );
});

test('a description push carries the answers block, so a rewrite does not drop it', async () => {
  const system = systemWith();
  try {
    const store = system.store;
    store.prDescriptions.recordPrBody({ originRef: 'issue:182:part:cursor', prNumber: 1, tail: TAIL });
    store.prDescriptions.appendDescription({
      originRef: 'issue:182:part:cursor',
      text: 'The cursor is read back at startup.',
      author: 'operator',
    });
    store.prReviews.recordAnswers({ prNumber: 1, ...record(), agentId: null });
    const bodies: string[] = [];
    const sink = new Proxy({} as ActionSink, {
      get: (_t, prop: string) =>
        prop === 'setPullBody'
          ? async (input: { body: string }): Promise<SendResult> => {
              bodies.push(input.body);
              return { ok: true };
            }
          : async (): Promise<SendResult> => ({ ok: true }),
    });
    const world = {
      pullRequests: [{ number: 1, state: 'open', branch: 'issue/182/cursor' }],
      issues: [],
    } as unknown as WorldSnapshot;
    await new PrDescriptionDesk({ sink, store, answersBlock: answersBlockFor(store, true) }).run(world);

    assert.equal(bodies.length, 1);
    assert.match(bodies[0]!, /^The cursor is read back at startup\./);
    assert.match(bodies[0]!, /<!-- lubbdubb:answers -->/);
    assert.equal(descriptionInBody(bodies[0]!, TAIL), 'The cursor is read back at startup.');
  } finally {
    system.store.close();
  }
});
