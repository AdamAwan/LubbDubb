import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type ReviewAreaRule } from '../src/config/config.js';
import { loadConfig } from './support/config.js';
import { buildSystem, type System } from './support/system.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { areasForPath } from '../src/review/areas.js';
import { authorKind, threadMarkedMachine } from '../src/review/authors.js';
import { threadStamped } from '../src/review/prReviewState.js';
import { DEFAULT_PR_REVIEW } from '../src/review/policy.js';
import type { Agent, PrReviewThread, WorldSnapshot } from '../src/types.js';

const BOT_AUTHORS = ['\\[bot\\]$'];

const AREAS: ReviewAreaRule[] = [
  { area: 'ui', path: '^web/src/' },
  { area: 'sql', path: '^src/store/' },
  { area: 'backend', path: '^src/(?!store/)' },
  { area: 'test', path: '\\.test\\.tsx?$' },
];

function build(overrides: Record<string, unknown> = {}): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-labels-'));
  const config = loadConfig({
    ...overrides,
    dbPath: ':memory:',
    deskRoot: join(dir, 'desk'),
    worktreeRoot: join(dir, 'wt'),
    heartbeatIntervalMs: 999_999,
  });
  return buildSystem(config, {
    worktrees: new FakeWorktreeManager(),
    errorMirror: () => {},
  });
}

function worldWithThread(opts: {
  path?: string;
  author?: string;
  body?: string;
  properties?: Record<string, string>;
  authorIsBot?: boolean;
}): WorldSnapshot {
  return {
    takenAt: new Date().toISOString(),
    issues: [],
    pullRequests: [
      {
        id: 'pr-42',
        number: 42,
        title: 'A pull request',
        branch: 'feature/x',
        ciStatus: 'passing',
        unresolvedComments: [],
        reviewThreads: [
          {
            id: 'c-1',
            author: opts.author ?? 'a-reviewer',
            body: opts.body ?? 'This comment is stale.',
            state: 'open',
            replies: [],
            ...(opts.path === undefined ? {} : { path: opts.path }),
            ...(opts.properties === undefined ? {} : { properties: opts.properties }),
            ...(opts.authorIsBot === undefined ? {} : { authorIsBot: opts.authorIsBot }),
          },
        ],
      },
    ],
  };
}

function reviewAgent(system: System): Agent {
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: 'Address review comments on PR #42',
    prompt: 'answer them',
    branch: 'feature/x',
    originRef: 'pr:42:comments',
    originTitle: 'A pull request',
  });
  return system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
}

function withKind(args: Record<string, unknown>): Record<string, unknown> {
  return args.thread === undefined || 'kind' in args ? args : { kind: { label: 'bug', line: 'a test reply' }, ...args };
}

async function callReply(system: System, agent: Agent, args: Record<string, unknown>) {
  const session = system.mcp.session(agent.id);
  assert.ok(session, 'a spawned agent has a live MCP credential');
  const result = (await session!.call('reply_to_review', withKind(args))) as {
    content: { text: string }[];
    isError?: boolean;
  };
  return { isError: result.isError === true, text: result.content[0]?.text ?? '' };
}

test('answering a thread records what it was about, with the path the world holds for it', async () => {
  const system = build();
  system.store.world.setWorldBaseline(worldWithThread({ path: 'web/src/components/Panel.tsx' }));
  const agent = reviewAgent(system);

  const res = await callReply(system, agent, {
    body: 'Dropped the comment — the spec owns that explanation.',
    thread: 'c-1',
    about_comment: true,
    changed_code: true,
    resolved: true,
  });
  assert.equal(res.isError, false);

  const [label] = system.store.prThreadLabels.listThreadLabelsSince('');
  assert.equal(label!.prNumber, 42);
  assert.equal(label!.threadId, 'c-1');
  assert.equal(label!.aboutComment, true);
  assert.equal(label!.changedCode, true);
  assert.equal(label!.resolved, true);
  assert.equal(label!.path, 'web/src/components/Panel.tsx', 'the path comes from the world, not the agent');
  assert.equal(label!.author, 'a-reviewer');
  system.store.close();
});

test('coming back to a thread replaces its label rather than counting it twice', async () => {
  const system = build();
  system.store.world.setWorldBaseline(worldWithThread({ path: 'src/store/tasks.ts' }));
  const agent = reviewAgent(system);

  await callReply(system, agent, { body: 'Defending this.', thread: 'c-1', about_comment: true, changed_code: false });
  await callReply(system, agent, {
    body: 'You were right, changed it.',
    thread: 'c-1',
    about_comment: false,
    changed_code: true,
  });

  const labels = system.store.prThreadLabels.listThreadLabelsSince('');
  assert.equal(labels.length, 1, 'one row per thread, however often the fleet came back');
  assert.equal(labels[0]!.aboutComment, false, 'the last answer wins');
  assert.equal(labels[0]!.changedCode, true);
  system.store.close();
});

test('a reply to the pull request itself is anchored to no thread, so it is labelled nowhere', async () => {
  const system = build();
  system.store.world.setWorldBaseline(worldWithThread({ path: 'src/system.ts' }));
  const agent = reviewAgent(system);

  const res = await callReply(system, agent, {
    body: 'Rebased onto main.',
    about_comment: false,
    changed_code: true,
  });
  assert.equal(res.isError, false);
  assert.equal(system.store.prThreadLabels.listThreadLabelsSince('').length, 0);
  system.store.close();
});

test('a thread the world holds no path for is recorded unanchored rather than guessed at', async () => {
  const system = build();
  system.store.world.setWorldBaseline(worldWithThread({}));
  const agent = reviewAgent(system);

  await callReply(system, agent, { body: 'Answered.', thread: 'c-1', about_comment: false, changed_code: false });

  const [label] = system.store.prThreadLabels.listThreadLabelsSince('');
  assert.equal(label!.path, null);
  assert.equal(areasForPath(label!.path, AREAS), null, 'null is not an area, and not the residual one either');
  system.store.close();
});

test('a path belongs to every area whose rule matches it, and to none where nothing does', () => {
  assert.deepEqual(areasForPath('web/src/components/Panel.tsx', AREAS), ['ui']);
  assert.deepEqual(areasForPath('src/store/tasks.ts', AREAS), ['sql']);
  assert.deepEqual(areasForPath('src/system.ts', AREAS), ['backend']);
  assert.deepEqual(areasForPath('web/src/cockpit/place.test.tsx', AREAS), ['ui', 'test'], 'overlap is kept');
  assert.deepEqual(areasForPath('README.md', AREAS), [], 'matched by nothing, but still anchored');
  assert.equal(areasForPath(null, AREAS), null);
});

test('a rule that is not a regular expression is skipped rather than throwing', () => {
  assert.deepEqual(
    areasForPath('src/system.ts', [
      { area: 'broken', path: '([' },
      { area: 'ok', path: '^src/' },
    ]),
    ['ok'],
  );
});

test('a machine is the provider’s word first, then the stamp this project declared, then its named list', () => {
  const policy = { ...DEFAULT_PR_REVIEW, publishedThreadProperty: 'ReviewTool', publishedThreadRole: 'finding' };

  assert.equal(authorKind('anyone', true, []), 'bot', 'the provider owning up settles it');
  assert.equal(authorKind('claude-code-review[bot]', null, BOT_AUTHORS), 'bot', 'and so does the named list');
  assert.equal(authorKind('a-person', null, BOT_AUTHORS), 'person');
  assert.equal(authorKind(null, null, BOT_AUTHORS), 'person', 'an author the world never named');

  const stamped: PrReviewThread = {
    id: 't',
    author: 'svc-review',
    body: 'x',
    state: 'open',
    replies: [],
    properties: { ReviewTool: '1', 'ReviewTool.role': 'finding' },
  };
  assert.equal(threadStamped(stamped, policy), true, 'the stamp the merge gate already reads');
  assert.equal(threadStamped({ ...stamped, properties: { ReviewTool: '1' } }, policy), false, 'the role must match');
  assert.equal(threadStamped({ ...stamped, properties: {} }, policy), false);
  assert.equal(threadStamped(stamped, DEFAULT_PR_REVIEW), false, 'a project that declared no stamp claims nothing');
});

test('an unlisted author reads as a person, and the pattern that will not compile is skipped', () => {
  assert.equal(authorKind('nobody-named-me', null, []), 'person');
  assert.equal(authorKind('x[bot]', null, ['([', '\\[bot\\]$']), 'bot');
});

test('the stamp the project declared is folded in at record time, not left for the reading to guess', async () => {
  const system = build({
    review: {
      ...DEFAULT_PR_REVIEW,
      enabled: true,
      publishedThreadProperty: 'ReviewTool',
      publishedThreadRole: 'finding',
    },
  });
  system.store.world.setWorldBaseline(
    worldWithThread({
      path: 'src/system.ts',
      author: 'svc-review',
      properties: { ReviewTool: '1', 'ReviewTool.role': 'finding' },
    }),
  );
  const agent = reviewAgent(system);

  await callReply(system, agent, { body: 'Done.', thread: 'c-1', about_comment: true, changed_code: true });

  const [row] = system.store.prThreadLabels.listThreadLabelsSince('');
  assert.equal(row!.authorIsBot, true, 'a poster the provider reports as an ordinary user, caught by the stamp');
  system.store.close();
});

test('with no stamp declared and nothing from the provider, the record says neither rather than person', async () => {
  const system = build();
  system.store.world.setWorldBaseline(worldWithThread({ path: 'src/system.ts', author: 'svc-review' }));
  const agent = reviewAgent(system);

  await callReply(system, agent, { body: 'Done.', thread: 'c-1', about_comment: false, changed_code: true });

  const [row] = system.store.prThreadLabels.listThreadLabelsSince('');
  assert.equal(row!.authorIsBot, null, 'null is "neither said", and the named list decides at read time');
  system.store.close();
});

test('a marker in the opening comment or a declared thread property marks the thread a machine’s', () => {
  const rules = { machineMarkers: ['<!-- bot -->', '(['], machineThreadProperties: ['PostedBy=claude', 'AgentPosted'] };
  const thread: PrReviewThread = { id: 't', author: 'a-person', body: 'Rename this.', state: 'open', replies: [] };

  assert.equal(threadMarkedMachine(thread, rules), false, 'a person’s comment with nothing declared');
  assert.equal(threadMarkedMachine({ ...thread, body: 'Rename this.\n<!-- bot -->' }, rules), true, 'the marker');
  assert.equal(threadMarkedMachine({ ...thread, properties: { PostedBy: 'claude' } }, rules), true, 'key and value');
  assert.equal(
    threadMarkedMachine({ ...thread, properties: { PostedBy: 'dana' } }, rules),
    false,
    'the value must match',
  );
  assert.equal(
    threadMarkedMachine({ ...thread, properties: { AgentPosted: 'yes' } }, rules),
    true,
    'a bare key: any value',
  );
  assert.equal(
    threadMarkedMachine({ ...thread, body: '<!-- bot -->' }, DEFAULT_PR_REVIEW),
    false,
    'nothing declared, nothing claimed',
  );
});

test('a marker the project declared is folded in at record time', async () => {
  const system = build({ review: { ...DEFAULT_PR_REVIEW, enabled: true, machineMarkers: ['<!-- bot -->'] } });
  system.store.world.setWorldBaseline(
    worldWithThread({ path: 'src/system.ts', author: 'a-person', body: 'Rename this.\n<!-- bot -->' }),
  );
  const agent = reviewAgent(system);

  await callReply(system, agent, { body: 'Done.', thread: 'c-1', about_comment: true, changed_code: true });

  const [row] = system.store.prThreadLabels.listThreadLabelsSince('');
  assert.equal(row!.authorIsBot, true, 'posted under a person’s own account, caught by the marker');
  system.store.close();
});

test('a marker wins over a provider that reports the poster as a person', async () => {
  const system = build({ review: { ...DEFAULT_PR_REVIEW, enabled: true, machineMarkers: ['<!-- bot -->'] } });
  system.store.world.setWorldBaseline(
    worldWithThread({
      path: 'src/system.ts',
      author: 'a-person',
      body: 'Rename this.\n<!-- bot -->',
      authorIsBot: false,
    }),
  );
  const agent = reviewAgent(system);

  await callReply(system, agent, { body: 'Done.', thread: 'c-1', about_comment: true, changed_code: true });

  const [row] = system.store.prThreadLabels.listThreadLabelsSince('');
  assert.equal(row!.authorIsBot, true, 'GitHub says false for a person’s login; the first source saying machine wins');
  system.store.close();
});
