import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { lookAtCovers, renderAnswersBlock } from '../src/pr/prAnswers.js';
import { aimedThreads, buildTriageAim, triageMissed, type AimedThread } from '../src/insights/triageAim.js';
import type { FindingsInput } from '../src/insights/findings.js';
import type { LabelUse, PrAnswer, PrAnswerQuestion, PrThreadLabel, WorldSnapshot } from '../src/types.js';

// → docs/spec/25-insights.md#did-review-triage-point-the-right-way

const DAY = 24 * 3_600_000;
const NOW = Date.parse('2026-12-09T12:00:00.000Z');
const HEAD = 'a1b2c3d4e5f6';

const ANSWER: PrAnswer = { kind: 'answer', answer: 'Tiny.', restsOn: 'the diff' };
const ANSWERS: Record<PrAnswerQuestion, PrAnswer> = {
  'asked-for': ANSWER,
  undone: ANSWER,
  missing: ANSWER,
  reach: ANSWER,
};

function build(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-aim-'));
  return buildSystem(
    loadConfig({
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
}

function world(threads: { id: string; path?: string }[]): WorldSnapshot {
  return {
    takenAt: new Date().toISOString(),
    issues: [],
    pullRequests: [
      {
        id: 'pr-42',
        number: 42,
        title: 'A pull request',
        branch: 'feature/x',
        headSha: HEAD,
        ciStatus: 'passing',
        unresolvedComments: [],
        reviewThreads: threads.map((t) => ({
          id: t.id,
          author: 'a-reviewer',
          body: 'This breaks.',
          state: 'open' as const,
          replies: [],
          ...(t.path === undefined ? {} : { path: t.path }),
        })),
      },
    ],
  };
}

async function call(system: System, originRef: string, tool: string, args: Record<string, unknown>) {
  const task = system.store.tasks.createTask({ kind: 'code', title: 'Work', prompt: 'do it', branch: 'x', originRef });
  const agent = system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
  const result = (await system.mcp.session(agent.id)!.call(tool, args)) as {
    isError?: boolean;
    content: { text?: string }[];
  };
  return { isError: result.isError === true, text: result.content[0]?.text ?? '' };
}

const TOOL_ANSWERS = {
  askedFor: { level: 'clear', verdict: 'Yes.', answer: 'Yes.', restsOn: 'the plan' },
  undone: { level: 'clear', verdict: 'Nothing.', answer: 'Nothing.', restsOn: 'the diff' },
  missing: { unknown: 'No ticket.' },
  reach: { level: 'stop', verdict: 'Billing.', answer: 'Billing.', restsOn: 'src/billing' },
};

test('the answers name where to read closely, and the block says so', async () => {
  const system = build();
  try {
    const refused = await call(system, `pr:42:answers:${HEAD}`, 'pr_answers', {
      ...TOOL_ANSWERS,
      lookAt: ['src/billing and everything else'],
    });
    assert.equal(refused.isError, true, 'a sentence is not a path');
    const ok = await call(system, `pr:42:answers:${HEAD}`, 'pr_answers', {
      ...TOOL_ANSWERS,
      lookAt: ['./src/billing/', 'src/billing', 'web/src/Pay.tsx'],
    });
    assert.equal(ok.isError, false, ok.text);
    const answers = system.store.prReviews.answersOf(42)!;
    assert.deepEqual(answers.lookAt, ['src/billing', 'web/src/Pay.tsx'], 'cleaned and without repeats');
    assert.match(renderAnswersBlock(answers), /\*\*Read closely:\*\* `src\/billing`, `web\/src\/Pay\.tsx`/);
    assert.doesNotMatch(renderAnswersBlock({ ...answers, lookAt: [] }), /Read closely/, 'none named, no line');
  } finally {
    system.store.close();
  }
});

test('a named folder covers what is under it, and nothing beside it', () => {
  assert.equal(lookAtCovers(['src/billing'], 'src/billing/charge.ts'), true);
  assert.equal(lookAtCovers(['src/billing/'], 'src/billing'), true);
  assert.equal(lookAtCovers(['src/billing'], 'src/billing-old/charge.ts'), false);
  assert.equal(lookAtCovers(['web/src/Pay.tsx'], 'web/src/Pay.tsx'), true);
  assert.equal(lookAtCovers(['web/src/Pay.tsx'], 'web/src/Pay.test.tsx'), false);
});

test('a review thread records whether the answers pointed at it, and null where they named nowhere', async () => {
  const system = build();
  try {
    system.store.world.setWorldBaseline(
      world([{ id: 'in', path: 'src/billing/charge.ts' }, { id: 'out', path: 'src/auth/login.ts' }, { id: 'pr' }]),
    );
    system.store.prReviews.recordAnswers({ prNumber: 42, headSha: HEAD, answers: ANSWERS, lookAt: [], agentId: null });
    const reply = (thread: string) =>
      call(system, 'pr:42:comments', 'reply_to_review', {
        body: 'Fixed.',
        thread,
        about_comment: false,
        changed_code: true,
        kind: { label: 'bug', line: 'a real fault' },
      });
    await reply('in');
    const pointed = (): Map<string, boolean | null> =>
      new Map(system.store.prThreadLabels.listThreadLabelsSince('').map((l) => [l.threadId, l.pointed]));
    assert.equal(pointed().get('in'), null, 'answers that named nowhere point at nothing');

    system.store.prReviews.recordAnswers({
      prNumber: 42,
      headSha: HEAD,
      answers: ANSWERS,
      lookAt: ['src/billing'],
      agentId: null,
    });
    for (const t of ['in', 'out', 'pr']) assert.equal((await reply(t)).isError, false);
    assert.equal(pointed().get('in'), true);
    assert.equal(pointed().get('out'), false);
    assert.equal(pointed().get('pr'), null, 'a thread on no file is in no place to have been pointed at');
  } finally {
    system.store.close();
  }
});

function thread(id: string, path: string | null, pointed: boolean | null, daysAgo: number): PrThreadLabel {
  return {
    prNumber: Number(id.split('-')[0]),
    threadId: id,
    aboutComment: false,
    changedCode: true,
    resolved: true,
    path,
    author: 'r',
    authorIsBot: false,
    pointed,
    agentId: 'a',
    taskId: 't',
    answeredAt: new Date(NOW - daysAgo * DAY).toISOString(),
  };
}

function kind(id: string, label: string): LabelUse {
  return {
    question: 'review_comment',
    label,
    line: 'x',
    goal: null,
    subject: `thread:${id.split('-')[0]}:${id}`,
    by: 'agent',
    at: new Date(NOW).toISOString(),
  };
}

function aimed(): AimedThread[] {
  const threads = [
    thread('1-a', 'src/billing/charge.ts', false, 1),
    thread('2-b', 'src/billing/refund.ts', false, 3),
    thread('3-c', 'src/billing/tax.ts', false, 5),
    thread('4-d', 'src/auth/login.ts', true, 2),
    thread('5-e', 'src/auth/token.ts', false, 2),
    thread('6-f', 'src/billing/x.ts', false, 4),
    thread('7-g', 'src/billing/y.ts', true, 20),
    thread('8-h', 'web/src/Pay.tsx', null, 1),
  ];
  const uses = threads.map((t) => kind(t.threadId, t.threadId === '6-f' ? 'naming' : 'bug'));
  return aimedThreads(threads, uses, [{ area: 'web', path: '^web/' }]);
}

test('only bug and security threads count, in their area, against the fortnight before', () => {
  const aim = buildTriageAim(aimed(), NOW);
  assert.equal(aim.inside, 1);
  assert.equal(aim.outside, 4, 'a naming thread is not a fault triage should have pointed at');
  assert.equal(aim.unaimed, 1);
  assert.deepEqual(aim.before, { inside: 1, outside: 0 });
  assert.deepEqual(aim.outsideByArea, [
    { label: 'src/billing', count: 3 },
    { label: 'src/auth', count: 1 },
  ]);
});

test('three missed in one area trips a finding whose action files a goal for the answers skill', () => {
  const input = {
    window: { from: NOW - 7 * DAY, to: NOW },
    aimed: aimed(),
  } as unknown as FindingsInput;
  const { counted, found } = triageMissed(input);
  assert.equal(counted, true);
  assert.equal(found.length, 1);
  assert.equal(found[0]!.subject, 'triage:src/billing');
  assert.match(found[0]!.lines[0]!.sentence, /src\/billing/);
  assert.equal(found[0]!.actions[0]!.kind, 'open_goal');
  assert.match(found[0]!.actions[0]!.ticket!.body, /lubbdubb-pr-answers/);
  assert.equal(triageMissed({ ...input, aimed: [] }).counted, false, 'nothing aimed, nothing counted');
});
