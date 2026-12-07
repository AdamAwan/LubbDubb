import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildTools } from '../src/mcp/tools.js';
import { buildSystem, type System } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { AUTOMATION_NOTE, HUMAN_NOTE, renderPrFooter } from '../src/pr/prFooter.js';
import { composeDescribedBody, descriptionInBody } from '../src/pr/prDescription.js';
import { renderPlanBlock } from '../src/pr/prPlanBlock.js';
import { signOff } from '../src/sink/signOff.js';
import type { ActionSink, PrCreateInput, SendResult } from '../src/sink/actionSink.js';
import type { McpTool } from '../src/mcp/protocol.js';
import type { Agent, PlanPart } from '../src/types.js';

// → docs/spec/07-pull-requests.md#the-footer

const BULLETS = [
  '- Sync cursors were rebuilt on every boot, so a restart replayed the whole backlog.',
  '- Stores the cursor per source and reads it at startup.',
].join('\n');

test("a part agent's bullets are kept off the pull request at the open, which carries the footer alone", async () => {
  const { tool, opened } = wire();
  const result = await tool.handler({ summary: 'sync cursor table', body: BULLETS });
  assert.equal(result.isError, undefined, JSON.stringify(result));
  const body = opened[0]!.body;

  const footer = renderPrFooter({ issueNumber: 12, issueTitle: 'Resume the sync', position: 1, total: 1 });
  assert.ok(body.endsWith(footer));
  assert.doesNotMatch(body, /Sync cursors were rebuilt/, 'the bullets are a draft for the operator, not the body');
});

test("a part's pull request opens with its plan above the footer, and the description replaces it", async () => {
  const { tool, opened, system } = wire();
  await tool.handler({ summary: 'sync cursor table' });
  const body = opened[0]!.body;
  const footer = renderPrFooter({ issueNumber: 12, issueTitle: 'Resume the sync', position: 1, total: 1 });
  assert.match(body, /Nobody has described this change yet/);
  assert.match(body, /\*\*This part\*\*\n\nThe cursor/);
  assert.match(body, /\*\*Done when\*\*\n\n- The cursor is stored per source\./);
  assert.match(body, /\*\*Where\*\*\n\nsrc\/store\//);
  assert.doesNotMatch(body, /The problem/, 'a plan with no diagnosis shows no empty section');
  assert.ok(body.endsWith(footer));

  assert.equal(descriptionInBody(body, footer), null, 'the plan is never adopted as a description');
  const [record] = system.store.prDescriptions.bodiesOnRecord([7]);
  assert.equal(record?.tail, footer, 'the recorded footer does not carry the plan');
  assert.equal(composeDescribedBody('The cursor is read back.', record.tail).includes('Done when'), false);
});

test('a description written on the provider beside the plan adopts only the person\u2019s words', () => {
  const plan = renderPlanBlock(null, { title: 'The cursor', acceptance: null, scope: '' } as PlanPart)!;
  const footer = renderPrFooter({ issueNumber: 12, issueTitle: 'Resume the sync', position: 1, total: 1 });
  assert.equal(descriptionInBody(`Mine.\n\n${plan}\n\n${footer}`, footer), 'Mine.');
  assert.equal(descriptionInBody(`${plan}\n\nMine.\n\n${footer}`, footer), 'Mine.');
});

test('the body ends in the automation note', async () => {
  const { tool, opened } = wire();
  await tool.handler({ summary: 'sync cursor table' });
  assert.match(opened[0]!.body, new RegExp(`${AUTOMATION_NOTE.replace(/\*/g, '\\*')} — automating PR busy work`));
});

test('a part names its position and the whole issue it belongs to', () => {
  const footer = renderPrFooter({ issueNumber: 12, issueTitle: 'Resume the sync', position: 2, total: 2 });
  assert.match(
    footer,
    /^---\n\nPart 2\/2 of #12 — Resume the sync\n\n<!-- lubbdubb:signoff -->\n\n🤖 Automated PR from \*\*LubbDubb\*\* — automating PR busy work so the user can [^\n]+\.$/,
  );
  assert.doesNotMatch(footer, /closes|fixes/i);
});

test('one rule and one robot line: the footer is the pull request body\u2019s whole sign-off', () => {
  const footer = renderPrFooter({ issueNumber: 12, issueTitle: 'Resume the sync', position: 1, total: 1 });
  const signed = signOff([BULLETS, footer].join('\n\n'), 'markdown');
  assert.equal(signed, [BULLETS, footer].join('\n\n'), 'signOff adds nothing to a body the footer already signed');
  assert.equal(signed.match(/^---$/gm)?.length, 1);
  assert.equal(signed.match(/🤖/g)?.length, 1);
});

test('a provider that expands an issue reference is not told the title twice', () => {
  const footer = renderPrFooter({
    issueNumber: 12,
    issueTitle: 'Resume the sync',
    position: 1,
    total: 2,
    expandsIssueRefs: true,
  });
  assert.match(footer, /Part 1\/2 of #12\n/);
  assert.doesNotMatch(footer, /Resume the sync/);
});

test("an operator's description is marked as a person's, above the footer", () => {
  const footer = renderPrFooter({ issueNumber: 12, issueTitle: 'Resume the sync', position: 1, total: 1 });
  const body = composeDescribedBody('  The cursor is read back at startup.  ', footer);
  assert.equal(body, ['The cursor is read back at startup.', HUMAN_NOTE, footer].join('\n\n'));
});

test('a mark over nothing labels an author who wrote nothing', () => {
  assert.equal(composeDescribedBody('', 'footer only'), 'footer only');
  assert.equal(composeDescribedBody('head only', '   '), ['head only', HUMAN_NOTE].join('\n\n'));
});

function wire(): { tool: McpTool; opened: PrCreateInput[]; system: System } {
  const system = build();
  const opened: PrCreateInput[] = [];
  const sink = {
    createPullRequest: async (input: PrCreateInput): Promise<SendResult> => {
      opened.push(input);
      return { ok: true, ref: '7' };
    },
  } as unknown as ActionSink;

  const agent = spawnAgent(system);
  const tool = buildTools(
    {
      store: system.store,
      agents: system.agents,
      openPr: { sink, defaultBranch: 'main', prompts: system.prompts, watchLabel: '', prRefStyle: '#' },
    },
    { agent, task: system.store.tasks.getTask(agent.taskId)! },
  ).find((t) => t.name === 'open_pr');
  assert.ok(tool, 'open_pr is built');
  return { tool, opened, system };
}

function build(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-prbody-'));
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      dbPath: ':memory:',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), errorMirror: () => {} },
  );
  system.store.world.setWorldBaseline({
    takenAt: '2026-09-01T00:00:00.000Z',
    pullRequests: [],
    issues: [
      {
        id: 'issue_12',
        number: 12,
        title: 'Resume the sync',
        body: '',
        state: 'open',
        labels: [],
        linkedPrNumber: null,
      },
    ],
  });
  const plan = system.store.plans.upsertPlan({ originRef: 'issue:12', title: 'Resume the sync', status: 'active' });
  system.store.plans.upsertPlanParts(plan.id, [
    {
      slug: 'cursor',
      seq: 1,
      title: 'The cursor',
      scope: 'src/store/',
      touches: [],
      dependsOn: [],
      rationale: null,
      acceptance: '- The cursor is stored per source.\n- Resume reads the cursor at boot.',
      size: null,
      expectedKind: null,
    },
  ]);
  return system;
}

function spawnAgent(system: System): Agent {
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: 'Work issue:12 part cursor',
    prompt: 'do it',
    branch: 'issue/12/cursor',
    originRef: 'issue:12:part:cursor',
    originTitle: 'The cursor',
  });
  return system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
}
