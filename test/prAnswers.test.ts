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
import { DEFAULT_PR_ANSWERS, type PrAnswersPolicy } from '../src/pr/prAnswersPolicy.js';
import type { ActionSink, SendResult } from '../src/sink/actionSink.js';
import type { PrAnswers, PullRequest, WorldSnapshot } from '../src/types.js';

// → docs/spec/41-answers-on-a-pull-request.md

const HEAD = 'a1b2c3d4e5f6';
const NEXT = 'f6e5d4c3b2a1';

function systemWith(prAnswers?: Partial<PrAnswersPolicy>): System {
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
      ...(prAnswers ? { prAnswers: { ...DEFAULT_PR_ANSWERS, ...prAnswers } } : {}),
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
  askedFor: {
    level: 'clear',
    verdict: 'Yes.',
    answer: 'The login race the ticket names.',
    restsOn: 'src/auth/login.ts',
  },
  undone: {
    level: 'clear',
    verdict: 'Nothing.',
    answer: 'No migration, nothing sent out. A revert undoes it.',
    restsOn: 'the diff',
  },
  missing: { unknown: 'The diff has no test and the ticket names none to compare.' },
  reach: { level: 'look', verdict: 'One screen.', answer: 'Only the login page.', restsOn: 'web/src/Login.tsx' },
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
      reach: { level: 'stop', verdict: 'Everywhere.', answer: 'Everywhere.' },
    });
    assert.equal(unfounded.isError, true, 'an answer without what it rests on is refused');
    assert.equal(system.store.prReviews.answersOf(7), null, 'and nothing was recorded');

    const reported = await callTool(system, `pr:7:answers:${HEAD}`, ANSWERS);
    assert.equal(reported.isError, false, reported.text);

    await system.harness.runCycle('manual');
    const body = bodies.get(7)!;
    assert.match(body, /^Fixes the race where two tabs log in at once\./, 'their text is left first and whole');
    assert.match(body, /<!-- lubbdubb:answers -->[\s\S]*<!-- \/lubbdubb:answers -->$/, 'the block is at the end');
    assert.match(
      body,
      /\| ⚪ \| \*\*Missing\?\*\* \| \*\*Unknown\.\*\* The diff has no test/,
      'unknown is drawn ⚪ with why',
    );
    assert.match(
      body,
      /\| 🟡 \| \*\*Reach\?\*\* \| \*\*One screen\.\*\* Only the login page\. \| web\/src\/Login\.tsx \|/,
    );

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
      reach: { level: 'look', verdict: 'Two screens.', answer: 'Login and signup.', restsOn: 'the diff' },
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

test('the block is a table: the light comes from level, the verdict leads, cells stay one line', () => {
  const block = renderAnswersBlock({
    headSha: HEAD,
    lookAt: ['src/export/rules.ts'],
    answers: {
      'asked-for': {
        kind: 'answer',
        level: 'look',
        verdict: 'Yes, one difference.',
        answer: 'An empty export is skipped | not refused\nas the plan says.',
        restsOn: 'Plan part `export-rules`',
      },
      undone: { kind: 'answer', level: 'stop', verdict: 'A migration.', answer: 'Adds a column.', restsOn: 'the diff' },
      missing: { kind: 'unknown', why: 'No ticket to compare.' },
      reach: {
        kind: 'answer',
        level: 'clear',
        verdict: 'Almost none.',
        answer: 'Nothing calls it.',
        restsOn: 'rules.ts',
      },
    },
  });
  assert.match(block, /^\| \| Question \| Answer \| Rests on \|$/m);
  assert.match(
    block,
    /^\| 🟡 \| \*\*Asked for\?\*\* \| \*\*Yes, one difference\.\*\* An empty export is skipped \\\| not refused as the plan says\. \| Plan part `export-rules` \|$/m,
    'pipes escaped, one line',
  );
  assert.match(block, /^\| 🔴 \| \*\*Can’t undo\?\*\*/m);
  assert.match(block, /^\| ⚪ \| \*\*Missing\?\*\* \| \*\*Unknown\.\*\* No ticket to compare\. \| — \|$/m);
  assert.match(block, /^\| 🟢 \| \*\*Reach\?\*\*/m);
  assert.match(block, /^👀 \*\*Read closely:\*\* `src\/export\/rules\.ts`$/m);
  assert.doesNotMatch(block, /---/, 'never a rule the footer could be mistaken for');
});

test('a row recorded before level and verdict still renders, without a light', () => {
  const block = renderAnswersBlock(record());
  assert.match(block, /^\| {2}\| \*\*Asked for\?\*\* \| Yes\. \| the plan \|$/m);
});

test('pr_answers refuses a missing level, a level on unknown, and a field past its configured bound', async () => {
  const system = systemWith({ maxVerdictChars: 12, maxAnswerChars: 60 });
  try {
    const origin = `pr:7:answers:${HEAD}`;
    const noLevel = await callTool(system, origin, { ...ANSWERS, askedFor: { ...ANSWERS.askedFor, level: undefined } });
    assert.equal(noLevel.isError, true);
    assert.match(noLevel.text, /level/);
    const levelled = await callTool(system, origin, { ...ANSWERS, missing: { unknown: 'No ticket.', level: 'look' } });
    assert.equal(levelled.isError, true, 'an unknown has no level');
    const noVerdict = await callTool(system, origin, { ...ANSWERS, reach: { ...ANSWERS.reach, verdict: ' ' } });
    assert.equal(noVerdict.isError, true);
    const longVerdict = await callTool(system, origin, {
      ...ANSWERS,
      reach: { ...ANSWERS.reach, verdict: 'Two whole screens.' },
    });
    assert.equal(longVerdict.isError, true, 'refused, not cut');
    assert.match(longVerdict.text, /past 12 characters/);
    const longAnswer = await callTool(system, origin, {
      ...ANSWERS,
      undone: { ...ANSWERS.undone, answer: 'x'.repeat(61) },
    });
    assert.match(longAnswer.text, /past 60 characters/);
    assert.equal(system.store.prReviews.answersOf(7), null, 'nothing was recorded');

    const ok = await callTool(system, origin, ANSWERS);
    assert.equal(ok.isError, false, ok.text);
    const stored = system.store.prReviews.answersOf(7)!.answers.reach;
    assert.deepEqual(stored, {
      kind: 'answer',
      level: 'look',
      verdict: 'One screen.',
      answer: 'Only the login page.',
      restsOn: 'web/src/Login.tsx',
    });
  } finally {
    system.store.close();
  }
});

test('how to fill level and verdict is appended to the prompt, with the configured bounds', async () => {
  const system = systemWith({ maxAnswerChars: 99 });
  try {
    openPersonPr(system, 'Fixes the race where two tabs log in at once.');
    await system.harness.runCycle('manual');
    const task = findTask(system.store, (t) => t.originRef === `pr:7:answers:${HEAD}`);
    assert.ok(task);
    assert.match(task!.prompt, /## Level and verdict[\s\S]*at most 99 characters/);
  } finally {
    system.store.close();
  }
});

test('answers that name fixes send one agent to the branch of a pull request the harness opened, never a person’s', async () => {
  const system = systemWith();
  try {
    openPersonPr(system, 'Fixes the race where two tabs log in at once.');
    await system.harness.runCycle('manual');
    const answered = await callTool(system, `pr:7:answers:${HEAD}`, {
      ...ANSWERS,
      missing: {
        level: 'look',
        verdict: 'A spec update.',
        answer: 'The login spec does not name the race.',
        restsOn: 'docs/login.md',
        fix: 'Add the race to docs/login.md.',
      },
      reach: {
        level: 'stop',
        verdict: 'Every login.',
        answer: 'Every customer logs in through it.',
        restsOn: 'src/auth/login.ts',
        fix: 'Put the new path behind the loginRace flag.',
      },
    });
    assert.equal(answered.isError, false, answered.text);
    for (const t of system.store.tasks.listTasks()) system.store.tasks.updateTask(t.id, { status: 'done' });

    await system.harness.runCycle('manual');
    assert.equal(
      findTask(system.store, (t) => t.originRef === 'pr:7:answers-fix'),
      undefined,
      'a pull request a person opened is theirs to push to',
    );

    system.store.prDescriptions.recordPrBody({ originRef: 'issue:182:part:login', prNumber: 7, tail: 'tail' });
    await system.harness.runCycle('manual');
    const fix = findTask(system.store, (t) => t.originRef === 'pr:7:answers-fix');
    assert.ok(fix, 'the harness’s own pull request gets one agent for the fixes');
    assert.equal(fix!.rule, 'pr-answers-fix');
    assert.equal(fix!.branch, 'fix/login-race', 'on the pull request’s own branch');
    assert.match(fix!.prompt, /Add the race to docs\/login\.md\./);
    assert.match(fix!.prompt, /loginRace flag/, 'reach is fixable too');
    assert.match(fix!.prompt, /Aim for green, not for perfect/);
    assert.doesNotMatch(fix!.prompt, /The login race the ticket names/, 'a clear answer is not sent');

    system.store.tasks.updateTask(fix!.id, { status: 'done' });
    system.connector.inject({ kind: 'pr_pushed', prNumber: 7, headSha: NEXT });
    await system.harness.runCycle('manual');
    assert.equal(
      system.store.tasks.listTasks().filter((t) => t.originRef === 'pr:7:answers-fix').length,
      1,
      'answers on an older head send nothing: the new head is answered first',
    );
  } finally {
    system.store.close();
  }
});

test('pr_answers refuses a fix on a clear answer or an unknown', async () => {
  const system = systemWith();
  try {
    openPersonPr(system, 'Described.');
    await system.harness.runCycle('manual');
    const clear = await callTool(system, `pr:7:answers:${HEAD}`, {
      ...ANSWERS,
      askedFor: { ...ANSWERS.askedFor, fix: 'Nothing to do.' },
    });
    assert.equal(clear.isError, true);
    assert.match(clear.text, /`fix` on a `clear` answer/);
    const unknown = await callTool(system, `pr:7:answers:${HEAD}`, {
      ...ANSWERS,
      missing: { ...ANSWERS.missing, fix: 'Write a test.' },
    });
    assert.equal(unknown.isError, true);
    assert.match(unknown.text, /`fix` with `unknown`/);
  } finally {
    system.store.close();
  }
});

test('a backslash in an answer is escaped, so it cannot unescape the cell’s pipe', () => {
  const block = renderAnswersBlock({
    headSha: HEAD,
    lookAt: [],
    answers: {
      'asked-for': { kind: 'answer', level: 'clear', verdict: 'Yes.', answer: 'Ends in a\\|b', restsOn: 'C:\\repo' },
      undone: { kind: 'unknown', why: 'n/a' },
      missing: { kind: 'unknown', why: 'n/a' },
      reach: { kind: 'unknown', why: 'n/a' },
    },
  });
  assert.match(block, /Ends in a\\\\\\\|b \| C:\\\\repo \|/);
});
