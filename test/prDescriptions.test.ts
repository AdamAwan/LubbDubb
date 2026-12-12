import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSystem, type System } from './support/system.js';
import { loadConfig } from './support/config.js';
import { buildApp } from '../src/server/app.js';
import { buildStateSnapshot } from '../src/server/stateSnapshot.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeWorldStore } from '../src/integrations/fake/fakeWorld.js';
import { AUTOMATION_NOTE, HUMAN_NOTE, renderPrFooter } from '../src/pr/prFooter.js';
import {
  composeDescribedBody,
  descriptionInBody,
  descriptionRefusal,
  descriptionStanding,
  PR_DESCRIPTION,
} from '../src/pr/prDescription.js';
import type { ActionSink, SendResult } from '../src/sink/actionSink.js';
import { PrBodyEditDesk } from '../src/pr/prBodyEditDesk.js';
import { findTask } from './support/tasks.js';
import { RuleDispatcher } from '../src/dispatcher/ruleDispatcher.js';
import type { Decision } from '../src/types.js';

// → docs/spec/pull-request-descriptions.md#the-operator-writes-the-description

function systemWith(): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-desc-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      userId: 'operator',
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    {
      gitObserver: new FakeGitObserver(),
      worktrees: new FakeWorktreeManager(),
      errorMirror: () => {},
    },
  );
}

test('the chain is append-only, so what shipped stays readable after a rewrite', () => {
  const system = systemWith();
  try {
    const ref = 'issue:390:part:validate';
    const first = system.store.prDescriptions.appendDescription({
      originRef: ref,
      text: 'Four routes each parse the payload their own way.',
      author: 'operator',
    });
    const second = system.store.prDescriptions.appendDescription({
      originRef: ref,
      text: 'Enqueue becomes the one place a payload is checked.',
      author: 'operator',
    });

    assert.equal(first.version, 1);
    assert.equal(first.supersedes, null);
    assert.equal(second.version, 2);
    assert.equal(second.supersedes, first.id, 'a version points at the one it supersedes');

    const chain = system.store.prDescriptions.listDescriptionVersions(ref);
    assert.equal(chain.length, 2, 'the earlier text is still there to read');
    assert.equal(chain[0]!.text, 'Four routes each parse the payload their own way.');
    assert.equal(system.store.prDescriptions.currentDescription(ref)!.id, second.id);
  } finally {
    system.store.close();
  }
});

test('a check lands on the version it read, never on whatever is newest', () => {
  const system = systemWith();
  try {
    const ref = 'issue:390:part:validate';
    const read = system.store.prDescriptions.appendDescription({
      originRef: ref,
      text: 'A missing row falls back to the old behaviour.',
      author: 'operator',
    });
    // The operator edits while their own Claude Code is still reading. A report that
    // landed on "the current one" would mark text the session never saw.
    const edited = system.store.prDescriptions.appendDescription({
      originRef: ref,
      text: 'A missing row throws, and the flag that would soften it defaults off.',
      author: 'operator',
    });

    const marked = system.store.prDescriptions.recordCheck({
      id: read.id,
      findings: [{ kind: 'contradicted', note: 'src/sync/resume.ts:91 throws on a missing row.', question: null }],
    });

    assert.equal(marked!.id, read.id);
    assert.equal(marked!.findings.length, 1);
    assert.equal(marked!.findings[0]!.question, null, 'a finding names a question only where it is one');
    assert.equal(
      system.store.prDescriptions.currentDescription(ref)!.checkedAt,
      null,
      'the version the operator has since written is unmarked',
    );
    assert.equal(system.store.prDescriptions.currentDescription(ref)!.id, edited.id);
  } finally {
    system.store.close();
  }
});

test('a report naming a version the store does not hold is answered null, not guessed at', () => {
  const system = systemWith();
  try {
    assert.equal(system.store.prDescriptions.recordCheck({ id: 'desc_gone', findings: [] }), null);
  } finally {
    system.store.close();
  }
});

test('a check is findings, not four answers, and a clean one is not an unchecked one', () => {
  const system = systemWith();
  try {
    const store = system.store.prDescriptions;

    const untouched = store.appendDescription({ originRef: 'issue:390:part:a', text: 'A.', author: 'operator' });
    assert.equal(descriptionStanding(untouched), 'unchecked');

    // A check that found nothing is a result, and has to stay tellable from no check.
    const clean = store.appendDescription({ originRef: 'issue:390:part:b', text: 'B.', author: 'operator' });
    assert.equal(descriptionStanding(store.recordCheck({ id: clean.id, findings: [] })!), 'clean');

    // Findings that name none of the four questions are the ordinary case, and the
    // record has to hold them — a check keyed by the questions could not.
    const gaps = store.appendDescription({ originRef: 'issue:390:part:c', text: 'C.', author: 'operator' });
    const gapped = store.recordCheck({
      id: gaps.id,
      findings: [
        { kind: 'gap', note: 'The rename in src/jobs/catalog.ts:8 is not mentioned.', question: null },
        { kind: 'gap', note: 'Nothing covers the older-build row.', question: 'missing' },
      ],
    })!;
    assert.equal(descriptionStanding(gapped), 'gaps');
    assert.deepEqual(
      gapped.findings.map((f) => f.question),
      [null, 'missing'],
      'the tag is optional and the order is the session’s',
    );

    // One contradiction outranks any number of gaps.
    const bad = store.appendDescription({ originRef: 'issue:390:part:d', text: 'D.', author: 'operator' });
    assert.equal(
      descriptionStanding(
        store.recordCheck({
          id: bad.id,
          findings: [
            { kind: 'gap', note: 'A gap.', question: null },
            { kind: 'contradicted', note: 'src/a.ts:1 does not do this.', question: null },
          ],
        })!,
      ),
      'contradicted',
    );
  } finally {
    system.store.close();
  }
});

test('a re-check replaces the reading rather than piling onto it', () => {
  const system = systemWith();
  try {
    const store = system.store.prDescriptions;
    const version = store.appendDescription({ originRef: 'issue:390:part:e', text: 'E.', author: 'operator' });
    store.recordCheck({ id: version.id, findings: [{ kind: 'gap', note: 'first pass', question: null }] });
    const second = store.recordCheck({ id: version.id, findings: [] })!;
    assert.deepEqual(second.findings, [], 'two sessions over one text are two readings, never one that found twice');
    assert.equal(descriptionStanding(second), 'clean');
  } finally {
    system.store.close();
  }
});

test('the goal-level read answers the newest of each part, which is what the board badges from', async () => {
  const system = systemWith();
  const { app } = await buildApp(system);
  try {
    system.store.prDescriptions.appendDescription({
      originRef: 'issue:390:part:schemas',
      text: 'The schemas move, and the old paths re-export.',
      author: 'operator',
    });
    system.store.prDescriptions.appendDescription({
      originRef: 'issue:390:part:validate',
      text: 'First draft.',
      author: 'operator',
    });
    system.store.prDescriptions.appendDescription({
      originRef: 'issue:390:part:validate',
      text: 'Enqueue becomes the one place a payload is checked.',
      author: 'operator',
    });
    // A different goal's part, to prove the prefix is a goal and not a LIKE that
    // catches #3900 on its way past.
    system.store.prDescriptions.appendDescription({
      originRef: 'issue:3901:part:validate',
      text: 'Another goal entirely.',
      author: 'operator',
    });

    const read = await app.inject({ method: 'GET', url: '/api/goals/390/descriptions' });
    assert.equal(read.statusCode, 200);
    const body = read.json() as { parts: Record<string, { text: string; version: number }> };
    assert.deepEqual(Object.keys(body.parts).sort(), ['schemas', 'validate']);
    assert.equal(body.parts.validate!.version, 2, 'the newest, never the chain');
    assert.equal(body.parts.validate!.text, 'Enqueue becomes the one place a payload is checked.');

    const none = await app.inject({ method: 'GET', url: '/api/goals/391/descriptions' });
    assert.deepEqual(none.json(), { parts: {} }, 'a goal nobody described answers empty, not absent');
  } finally {
    await app.close();
    system.store.close();
  }
});

test('the refusal bounds the field and asserts nothing about its shape', () => {
  // `prBodyRefusal` exists because asking an agent for a shape did not work. A person
  // writing about a change they read is not that party, and a refusal that bounced
  // their prose for a semicolon would teach them to write for the checker.
  assert.equal(
    descriptionRefusal(
      'A restart replays the whole feed; boot now reads the stored cursor. Nothing covers an older row.',
    ),
    null,
    'semicolons, long sentences and prose paragraphs are all the operator’s business',
  );
  assert.equal(descriptionRefusal('## Summary\n\nThis change persists the cursor.'), null, 'headings too');
  assert.match(descriptionRefusal('   ') ?? '', /nothing in it/);
  assert.match(descriptionRefusal('x'.repeat(PR_DESCRIPTION.maxChars + 1)) ?? '', /the limit is/);
});

test('a part\u2019s description is written and read by the part', async () => {
  {
    const system = systemWith();
    const { app } = await buildApp(system);
    try {
      const written = await app.inject({
        method: 'POST',
        url: '/api/goals/390/parts/validate/description',
        payload: { text: 'Enqueue becomes the one place a payload is checked.' },
      });
      assert.equal(written.statusCode, 200);

      const read = await app.inject({ method: 'GET', url: '/api/goals/390/parts/validate/description' });
      const body = read.json() as { current: { text: string; originRef: string; author: string | null } };
      assert.equal(body.current.originRef, 'issue:390:part:validate', 'keyed on the part, because a part is a PR');
      assert.equal(body.current.text, 'Enqueue becomes the one place a payload is checked.');
      assert.equal(body.current.author, 'operator');

      const empty = await app.inject({
        method: 'POST',
        url: '/api/goals/390/parts/validate/description',
        payload: { text: '   ' },
      });
      assert.equal(empty.statusCode, 400, 'an empty description is refused rather than stored');
    } finally {
      await app.close();
      system.store.close();
    }
  }
});

test('the pull request page writes by number, resolving the part from the record open_pr wrote', async () => {
  const system = systemWith();
  const { app } = await buildApp(system);
  try {
    /* The record `open_pr` writes at the open, which is the only mapping either
       direction reads — `plan_parts.pr_number` is a reading of the world and a page
       keyed off it would offer the field whenever the next world read landed.
       → docs/spec/pull-request-descriptions.md#the-pull-requests-own-page-is-where-it-is-written */
    system.store.prDescriptions.recordPrBody({
      originRef: 'issue:390:part:validate',
      prNumber: 413,
      tail: 'evidence',
    });

    const before = await app.inject({ method: 'GET', url: '/api/prs/413/description' });
    assert.equal(before.statusCode, 200);
    assert.deepEqual(before.json(), {
      originRef: 'issue:390:part:validate',
      current: null,
      versions: [],
      draft: null,
    });

    const written = await app.inject({
      method: 'POST',
      url: '/api/prs/413/description',
      payload: { text: 'Enqueue becomes the one place a payload is checked.' },
    });
    assert.equal(written.statusCode, 200);

    const read = await app.inject({ method: 'GET', url: '/api/prs/413/description' });
    const body = read.json() as { originRef: string; current: { text: string; originRef: string } };
    assert.equal(body.originRef, 'issue:390:part:validate');
    assert.equal(
      body.current.originRef,
      'issue:390:part:validate',
      'the version is the part\u2019s, however it was written',
    );
    assert.equal(body.current.text, 'Enqueue becomes the one place a payload is checked.');

    assert.deepEqual(
      system.store.prDescriptions.goalDescriptions(390)['validate']?.text,
      'Enqueue becomes the one place a payload is checked.',
      'the board reads the same row the pull request page wrote',
    );

    const empty = await app.inject({ method: 'POST', url: '/api/prs/413/description', payload: { text: '  ' } });
    assert.equal(empty.statusCode, 400, 'an empty description is refused here too');
  } finally {
    await app.close();
    system.store.close();
  }
});

test('a pull request that is not a part\u2019s answers with no part, and refuses a description', async () => {
  const system = systemWith();
  const { app } = await buildApp(system);
  try {
    /* A pull request this deployment did not open for a part: the page draws nothing
       rather than offering a field whose write has nowhere to land. */
    const read = await app.inject({ method: 'GET', url: '/api/prs/9999/description' });
    assert.equal(read.statusCode, 200);
    assert.deepEqual(read.json(), { originRef: null, current: null, versions: [], draft: null });

    const written = await app.inject({
      method: 'POST',
      url: '/api/prs/9999/description',
      payload: { text: 'Something about a pull request nobody opened for a part.' },
    });
    assert.equal(written.statusCode, 400);
    assert.match(
      (written.json() as { error: string }).error,
      /not a part\u2019s pull request|not a part's pull request/,
    );
  } finally {
    await app.close();
    system.store.close();
  }
});

/**
 * A sink that records what body actually left for the provider, and quietly succeeds
 * at everything else `open_pr` does on its way out — the watch seed and the work-item
 * link. The fake provider keeps no body on its pull requests, so the world cannot
 * answer the one question this file is asking.
 */
type RecordingSink = ActionSink & {
  opened: { title: string; body: string }[];
  bodies: { prNumber: number; body: string }[];
};

function recordingSink(): RecordingSink {
  const opened: { title: string; body: string }[] = [];
  const bodies: { prNumber: number; body: string }[] = [];
  return new Proxy({} as RecordingSink, {
    get(_t, prop: string) {
      if (prop === 'opened') return opened;
      if (prop === 'bodies') return bodies;
      if (prop === 'createPullRequest')
        return async (input: { title: string; body: string }): Promise<SendResult> => {
          opened.push({ title: input.title, body: input.body });
          return { ok: true, ref: String(opened.length) };
        };
      if (prop === 'setPullBody')
        return async (input: { prNumber: number; body: string }): Promise<SendResult> => {
          bodies.push({ prNumber: input.prNumber, body: input.body });
          return { ok: true };
        };
      return async (): Promise<SendResult> => ({ ok: true });
    },
  });
}

async function callOpenPr(
  system: System,
  originRef: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; text: string }> {
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: `Work ${originRef}`,
    prompt: 'do it',
    branch: 'issue/182',
    originRef,
  });
  const agent = system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
  const session = system.mcp.session(agent.id);
  assert.ok(session, 'a spawned agent has a live MCP credential');
  const result = (await session.call('open_pr', args)) as {
    isError?: boolean;
    content: { text?: string }[];
  };
  return { isError: result.isError === true, text: result.content[0]?.text ?? '' };
}

function seedParts(system: System): void {
  const plan = system.store.plans.upsertPlan({
    originRef: 'issue:182',
    title: 'Ticket sync rewrite',
    status: 'active',
    reason: 'Cursor before reader.',
  });
  system.store.plans.upsertPlanParts(
    plan.id,
    ['cursor', 'reader'].map((slug, i) => ({
      slug,
      seq: i + 1,
      title: slug,
      scope: 'src/sync',
      dependsOn: [],
      rationale: null,
      acceptance: null,
      touches: [],
      size: null,
      expectedKind: 'code' as const,
    })),
  );
}

test('with the flag on nothing of the operator\u2019s ships at the open \u2014 there is nothing to describe yet', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-desc-'));
  const sink = recordingSink();
  const system = manualSystem(dir, sink);
  try {
    system.connector.inject({ kind: 'new_issue', number: 182, title: 'Ticket sync rewrite', body: '' });
    await system.harness.runCycle('manual');
    seedParts(system);

    // A description written before the pull request exists \u2014 which the cockpit does not
    // offer, and which must not ship even when the store holds one.
    system.store.prDescriptions.appendDescription({
      originRef: 'issue:182:part:cursor',
      text: 'A restart replays the whole feed, which is the bug people see.',
      author: 'operator',
    });

    const opened = await callOpenPr(system, 'issue:182:part:cursor', { summary: 'read the cursor back' });
    assert.equal(opened.isError, false, opened.text);
    assert.doesNotMatch(
      sink.opened[0]!.body,
      /A restart replays/,
      'the open carries the evidence and the reference alone',
    );

    // The other half of the posture: nothing here holds a pull request up.
    const bare = await callOpenPr(system, 'issue:182:part:reader', { summary: 'retire the in-memory map' });
    assert.equal(bare.isError, false, 'a part nobody described still opens');

    // The agent's body is kept as a draft, never shipped at the open.
    const drafted = await callOpenPr(system, 'issue:182:part:cursor', {
      summary: 'something else',
      body: '- I will describe my own change, thanks.',
    });
    assert.equal(drafted.isError, false, drafted.text);
    assert.doesNotMatch(sink.opened[2]!.body, /describe my own change/, 'a draft is not on the pull request');
    assert.equal(
      system.store.prDescriptions.draftOf('issue:182:part:cursor')?.text,
      '- I will describe my own change, thanks.',
    );

    // And it answers to the same rules as with the flag off.
    const refused = await callOpenPr(system, 'issue:182:part:cursor', {
      summary: 'something else',
      body: 'A paragraph; not a bullet list.',
    });
    assert.equal(refused.isError, true);
    assert.equal(sink.opened.length, 3, 'the refusal happened before anything left');
  } finally {
    system.store.close();
  }
});

test('a description written against the open pull request is put at the top of its body', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-desc-'));
  const sink = recordingSink();
  const system = manualSystem(dir, sink);
  try {
    system.connector.inject({ kind: 'new_issue', number: 182, title: 'Ticket sync rewrite', body: '' });
    await system.harness.runCycle('manual');
    seedParts(system);

    const opened = await callOpenPr(system, 'issue:182:part:cursor', { summary: 'read the cursor back' });
    assert.equal(opened.isError, false, opened.text);
    const tail = footerOf(sink.opened[0]!.body);

    system.store.prDescriptions.appendDescription({
      originRef: 'issue:182:part:cursor',
      text: 'A restart replays the whole feed, which is the bug people see.',
      author: 'operator',
    });
    await system.harness.runCycle('manual');

    assert.equal(sink.bodies.length, 1, 'one push, onto the pull request the part opened');
    assert.equal(sink.bodies[0]!.prNumber, 1);
    assert.match(sink.bodies[0]!.body, /^A restart replays the whole feed, which is the bug people see\./);
    assert.ok(sink.bodies[0]!.body.endsWith(tail), 'in front of the tail the open wrote, never instead of it');

    // Pushed once and only once: a settled version is not re-sent on every pulse.
    await system.harness.runCycle('manual');
    assert.equal(sink.bodies.length, 1);

    // A rewrite is a new version, so it is a new push.
    system.store.prDescriptions.appendDescription({
      originRef: 'issue:182:part:cursor',
      text: 'The cursor is read back at startup, so a restart resumes where it stopped.',
      author: 'operator',
    });
    await system.harness.runCycle('manual');
    assert.equal(sink.bodies.length, 2);
    assert.match(sink.bodies[1]!.body, /^The cursor is read back at startup/);
  } finally {
    system.store.close();
  }
});

test('a part whose pull request never opened is never pushed, however much is written about it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-desc-'));
  const sink = recordingSink();
  const system = manualSystem(dir, sink);
  try {
    system.connector.inject({ kind: 'new_issue', number: 182, title: 'Ticket sync rewrite', body: '' });
    await system.harness.runCycle('manual');
    seedParts(system);

    system.store.prDescriptions.appendDescription({
      originRef: 'issue:182:part:reader',
      text: 'Written against a plan, about a pull request that does not exist.',
      author: 'operator',
    });
    await system.harness.runCycle('manual');

    assert.equal(sink.bodies.length, 0, 'the join on the opened-body record is what refuses it');
  } finally {
    system.store.close();
  }
});

function manualSystem(dir: string, sink: ActionSink, autoUseAgentDescriptions = false): System {
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      userId: 'operator',
      autoUseAgentDescriptions,
      maxConcurrentAgents: 10,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
    }),
    { worktrees: new FakeWorktreeManager(), sink, errorMirror: () => {} },
  );
}

test('an open pull request nobody described is on the wire as an ask, and stops being one when it is written', async () => {
  const system = systemWith();
  try {
    system.connector.inject({ kind: 'new_issue', number: 182, title: 'Ticket sync rewrite', body: '' });
    await system.harness.runCycle('manual');
    seedParts(system);

    assert.deepEqual(
      buildStateSnapshot(system).undescribedParts,
      [],
      'a part with no pull request open has nothing to describe yet',
    );

    const opened = await callOpenPr(system, 'issue:182:part:cursor', { summary: 'read the cursor back' });
    assert.equal(opened.isError, false, opened.text);
    await system.harness.runCycle('manual');

    assert.deepEqual(
      buildStateSnapshot(system).undescribedParts.map((p) => [p.originRef, p.prNumber]),
      [['issue:182:part:cursor', 1]],
      'the open is what raises the ask, and only for the part that opened',
    );

    system.store.prDescriptions.appendDescription({
      originRef: 'issue:182:part:cursor',
      text: 'A restart replays the whole feed, which is the bug people see.',
      author: 'operator',
    });

    assert.deepEqual(buildStateSnapshot(system).undescribedParts, [], 'written is written, pushed or not');
  } finally {
    system.store.close();
  }
});

test('the ask goes with the pull request, because a merged change is one nobody is going to describe', async () => {
  const system = systemWith();
  try {
    system.connector.inject({ kind: 'new_issue', number: 182, title: 'Ticket sync rewrite', body: '' });
    await system.harness.runCycle('manual');
    seedParts(system);
    const opened = await callOpenPr(system, 'issue:182:part:cursor', { summary: 'read the cursor back' });
    assert.equal(opened.isError, false, opened.text);
    await system.harness.runCycle('manual');
    assert.equal(buildStateSnapshot(system).undescribedParts.length, 1);

    system.connector.inject({ kind: 'pr_closed', prNumber: 1, merged: true });
    await system.harness.runCycle('manual');

    assert.deepEqual(buildStateSnapshot(system).undescribedParts, [], 'the review it was owed to is over');
  } finally {
    system.store.close();
  }
});

// → docs/spec/pull-request-descriptions.md#a-closed-pull-request-is-owed-nothing
test('a description owed to a closed pull request is settled, never pushed, and stays settled past the closed window', async () => {
  const system = systemWith();
  try {
    const sent: number[] = [];
    const send = system.connector.setPullBody.bind(system.connector);
    system.connector.setPullBody = (input) => {
      sent.push(input.prNumber);
      return send(input);
    };
    system.connector.inject({ kind: 'new_issue', number: 182, title: 'Ticket sync rewrite', body: '' });
    await system.harness.runCycle('manual');
    seedParts(system);
    const opened = await callOpenPr(system, 'issue:182:part:cursor', { summary: 'read the cursor back' });
    assert.equal(opened.isError, false, opened.text);
    await system.harness.runCycle('manual');

    system.store.prDescriptions.appendDescription({
      originRef: 'issue:182:part:cursor',
      text: 'A restart replays the whole feed.',
      author: 'operator',
    });
    await system.harness.runCycle('manual');
    assert.deepEqual(sent, [1], 'written while open, it reaches the pull request');

    system.connector.inject({ kind: 'pr_closed', prNumber: 1, merged: true });
    await system.harness.runCycle('manual');
    system.store.prDescriptions.appendDescription({
      originRef: 'issue:182:part:cursor',
      text: 'Written after the merge, for a review that is over.',
      author: 'operator',
    });
    const errorsBefore = system.store.errors.listErrors().length;
    await system.harness.runCycle('manual');

    assert.deepEqual(sent, [1], 'nothing is sent onto a closed pull request');
    assert.deepEqual(system.store.prDescriptions.unpushedDescriptions(), [], 'the row is settled');

    new FakeWorldStore(system.store).mutate((world) => (world.closedPullRequests = []));
    await system.harness.runCycle('manual');
    await system.harness.runCycle('manual');

    assert.deepEqual(sent, [1], 'aged out of the closed list, it is still owed nothing');
    assert.equal(system.store.errors.listErrors().length, errorsBefore, 'and nothing is recorded as failing');
  } finally {
    system.store.close();
  }
});

// → docs/spec/pull-request-descriptions.md#a-closed-pull-request-is-owed-nothing
test('a description written after its pull request aged out of the closed window is owed nothing, by the archive', async () => {
  const system = systemWith();
  try {
    const sent: number[] = [];
    const send = system.connector.setPullBody.bind(system.connector);
    system.connector.setPullBody = (input) => {
      sent.push(input.prNumber);
      return send(input);
    };
    system.connector.inject({ kind: 'new_issue', number: 182, title: 'Ticket sync rewrite', body: '' });
    await system.harness.runCycle('manual');
    seedParts(system);
    const opened = await callOpenPr(system, 'issue:182:part:cursor', { summary: 'read the cursor back' });
    assert.equal(opened.isError, false, opened.text);
    await system.harness.runCycle('manual');

    system.connector.inject({ kind: 'pr_closed', prNumber: 1, merged: true });
    await system.harness.runCycle('manual');
    new FakeWorldStore(system.store).mutate((world) => (world.closedPullRequests = []));
    await system.harness.runCycle('manual');

    system.store.prDescriptions.appendDescription({
      originRef: 'issue:182:part:cursor',
      text: 'Written long after the merge.',
      author: 'operator',
    });
    const errorsBefore = system.store.errors.listErrors().length;
    await system.harness.runCycle('manual');
    await system.harness.runCycle('manual');

    assert.deepEqual(sent, [], 'nothing is sent onto an archived pull request');
    assert.deepEqual(system.store.prDescriptions.unpushedDescriptions(), [], 'the row is settled');
    assert.equal(system.store.errors.listErrors().length, errorsBefore, 'and nothing is recorded as failing');
  } finally {
    system.store.close();
  }
});

test('the two authors of a described body are separated, so a reviewer knows who wrote what', () => {
  const footer = renderPrFooter({ issueNumber: 12, issueTitle: 'Resume the sync', position: 1, total: 1 });
  const body = composeDescribedBody('  The cursor is read back at startup.  ', footer);

  const mark = body.indexOf(HUMAN_NOTE);
  assert.ok(mark > 0, 'the mark sits under the operator\u2019s prose');
  assert.ok(body.slice(0, mark).includes('read back at startup'), 'the operator is above it');
  assert.ok(body.slice(mark).includes(AUTOMATION_NOTE), 'the harness\u2019s own footer is below it');

  // A mark with nothing on one side of it labels an author who wrote nothing.
  assert.equal(composeDescribedBody('', footer), footer);
  assert.doesNotMatch(composeDescribedBody('', footer), new RegExp(HUMAN_NOTE));
});

async function callTool(
  system: System,
  originRef: string,
  tool: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; text: string }> {
  const task = system.store.tasks.createTask({
    kind: 'code',
    title: `Work ${originRef}`,
    prompt: 'do it',
    branch: 'describe/pr/1',
    originRef,
  });
  const agent = system.agents.spawn(task, mkdtempSync(join(tmpdir(), 'lubbdubb-wt-')));
  const session = system.mcp.session(agent.id);
  assert.ok(session, 'a spawned agent has a live MCP credential');
  const result = (await session.call(tool, args)) as { isError?: boolean; content: { text?: string }[] };
  return { isError: result.isError === true, text: result.content[0]?.text ?? '' };
}

// → docs/spec/pull-request-descriptions.md#the-agents-draft
test('where the agent sent no draft, handing it over dispatches one to write it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-desc-'));
  const sink = recordingSink();
  const system = manualSystem(dir, sink);
  const { app } = await buildApp(system);
  try {
    system.connector.inject({ kind: 'new_issue', number: 182, title: 'Ticket sync rewrite', body: '' });
    await system.harness.runCycle('manual');
    seedParts(system);
    const opened = await callOpenPr(system, 'issue:182:part:cursor', { summary: 'read the cursor back' });
    assert.equal(opened.isError, false, opened.text);
    const tail = footerOf(sink.opened[0]!.body);
    system.connector.inject({ kind: 'new_pr', number: 1, title: 'read the cursor back', branch: 'issue/182/cursor' });
    await system.harness.runCycle('manual');
    assert.equal(
      findTask(system.store, (t) => t.rule === 'pr-describe'),
      undefined,
      'nothing hands a description over by itself',
    );

    const handed = await app.inject({ method: 'POST', url: '/api/prs/1/description/handoff' });
    assert.equal(handed.statusCode, 200, handed.body);
    assert.deepEqual(buildStateSnapshot(system).undescribedParts, [], 'handed over is no longer an ask');

    await system.harness.runCycle('manual');
    const task = findTask(system.store, (t) => t.originRef === 'issue:182:describe:1');
    assert.ok(task, 'the press puts one agent on it');
    assert.equal(task!.rule, 'pr-describe');

    const refused = await callTool(system, 'issue:182:describe:1', 'pr_describe', {
      body: 'A paragraph; not a bullet list.',
    });
    assert.equal(refused.isError, true, 'the same checks open_pr runs with the key off');

    const wrong = await callTool(system, 'issue:182:part:cursor', 'pr_describe', { body: '- Reads the cursor.' });
    assert.equal(wrong.isError, true, 'only a describe dispatch may write one');

    const written = await callTool(system, 'issue:182:describe:1', 'pr_describe', {
      body: '- A restart replays the whole feed.\n- The cursor is now read back at startup.',
    });
    assert.equal(written.isError, false, written.text);

    await system.harness.runCycle('manual');
    assert.equal(sink.bodies.length, 1);
    assert.match(sink.bodies[0]!.body, /^- A restart replays the whole feed\./);
    assert.ok(sink.bodies[0]!.body.endsWith(tail), 'in front of the footer, never instead of it');
    assert.ok(!sink.bodies[0]!.body.includes(HUMAN_NOTE), 'an agent’s body is not marked as a person’s');

    await system.harness.runCycle('manual');
    assert.equal(sink.bodies.length, 1, 'pushed once');

    const read = await app.inject({ method: 'GET', url: '/api/prs/1/description' });
    assert.match((read.json() as { draft: { text: string } }).draft.text, /read back at startup/);
  } finally {
    await app.close();
    system.store.close();
  }
});

test('a hand-off is refused once the operator has written their own', async () => {
  const system = systemWith();
  const { app } = await buildApp(system);
  try {
    system.store.prDescriptions.recordPrBody({ originRef: 'issue:390:part:validate', prNumber: 413, tail: 'x' });
    system.store.prDescriptions.appendDescription({
      originRef: 'issue:390:part:validate',
      text: 'Mine.',
      author: 'operator',
    });
    const handed = await app.inject({ method: 'POST', url: '/api/prs/413/description/handoff' });
    assert.equal(handed.statusCode, 400);
    const stray = await app.inject({ method: 'POST', url: '/api/prs/999/description/handoff' });
    assert.equal(stray.statusCode, 400, 'a pull request that is not a part’s has nothing to hand over');
  } finally {
    await app.close();
    system.store.close();
  }
});

test('the agent\u2019s draft is kept hidden, and using it puts it on the pull request at once', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-desc-'));
  const sink = recordingSink();
  const system = manualSystem(dir, sink);
  const { app } = await buildApp(system);
  try {
    system.connector.inject({ kind: 'new_issue', number: 182, title: 'Ticket sync rewrite', body: '' });
    await system.harness.runCycle('manual');
    seedParts(system);
    const opened = await callOpenPr(system, 'issue:182:part:cursor', {
      summary: 'read the cursor back',
      body: '- A restart replays the whole feed.',
    });
    assert.equal(opened.isError, false, opened.text);
    const tail = footerOf(sink.opened[0]!.body);
    system.connector.inject({ kind: 'new_pr', number: 1, title: 'read the cursor back', branch: 'issue/182/cursor' });
    await system.harness.runCycle('manual');
    assert.equal(sink.bodies.length, 0, 'a draft nobody chose stays off the pull request');
    assert.equal(buildStateSnapshot(system).undescribedParts.length, 1, 'and the ask still stands');

    const read = await app.inject({ method: 'GET', url: '/api/prs/1/description' });
    assert.equal((read.json() as { draft: { text: string } }).draft.text, '- A restart replays the whole feed.');

    const used = await app.inject({ method: 'POST', url: '/api/prs/1/description/handoff' });
    assert.equal(used.statusCode, 200, used.body);
    await system.harness.runCycle('manual');
    assert.equal(
      findTask(system.store, (t) => t.rule === 'pr-describe'),
      undefined,
      'a draft already written needs no agent',
    );
    assert.equal(sink.bodies.length, 1);
    assert.equal(sink.bodies[0]!.body, `- A restart replays the whole feed.\n\n${tail}`);
  } finally {
    await app.close();
    system.store.close();
  }
});

test('with auto-use on, the agent\u2019s draft goes on the pull request with no press', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-desc-'));
  const sink = recordingSink();
  const system = manualSystem(dir, sink, true);
  try {
    system.connector.inject({ kind: 'new_issue', number: 182, title: 'Ticket sync rewrite', body: '' });
    await system.harness.runCycle('manual');
    seedParts(system);
    const opened = await callOpenPr(system, 'issue:182:part:cursor', {
      summary: 'read the cursor back',
      body: '- A restart replays the whole feed.',
    });
    assert.equal(opened.isError, false, opened.text);
    const tail = footerOf(sink.opened[0]!.body);
    system.connector.inject({ kind: 'new_pr', number: 1, title: 'read the cursor back', branch: 'issue/182/cursor' });
    await system.harness.runCycle('manual');
    assert.equal(buildStateSnapshot(system).undescribedParts.length, 0, 'the ask is answered');
    assert.equal(sink.bodies.length, 1);
    assert.equal(sink.bodies[0]!.body, `- A restart replays the whole feed.\n\n${tail}`);
  } finally {
    system.store.close();
  }
});

// → docs/spec/pull-request-descriptions.md#every-description-is-checked-without-asking
test('every description the operator writes is checked by an agent without asking, and raised only when it found something', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-desc-'));
  const sink = recordingSink();
  const system = manualSystem(dir, sink);
  const { app } = await buildApp(system);
  try {
    system.connector.inject({ kind: 'new_issue', number: 182, title: 'Ticket sync rewrite', body: '' });
    await system.harness.runCycle('manual');
    seedParts(system);
    const opened = await callOpenPr(system, 'issue:182:part:cursor', { summary: 'read the cursor back' });
    assert.equal(opened.isError, false, opened.text);
    system.connector.inject({ kind: 'new_pr', number: 1, title: 'read the cursor back', branch: 'issue/182/cursor' });
    await system.harness.runCycle('manual');
    assert.equal(
      findTask(system.store, (t) => t.rule === 'pr-description-check'),
      undefined,
      'nothing to check before anybody writes',
    );

    const written = await app.inject({
      method: 'POST',
      url: '/api/prs/1/description',
      payload: { text: 'The cursor is read back at startup, so a restart no longer replays the feed.' },
    });
    assert.equal(written.statusCode, 200, written.body);
    const versionId = (written.json() as { version: { id: string } }).version.id;
    system.store.signals.startRefresh('sig');
    system.store.signals.endRefresh('sig', {
      status: 'ok',
      summary: 's',
      costUsd: null,
      signals: [
        {
          name: 'live-bugs',
          summary: 'Bugs',
          entries: [{ feature: null, module: null, summary: 'Login slow for all' }],
          freshForMinutes: 60,
        },
      ],
    });

    await system.harness.runCycle('manual');
    const task = findTask(system.store, (t) => t.originRef === 'issue:182:describe-check:1');
    assert.ok(task, 'the write alone puts one agent on it');
    assert.equal(task!.rule, 'pr-description-check');
    assert.match(task!.prompt, /restart no longer replays the feed/, 'the agent is given what the operator wrote');
    assert.match(task!.prompt, new RegExp(versionId), 'and the version it is reading');
    assert.match(task!.prompt, /`live-bugs`[\s\S]*Login slow for all/, 'and the signals on its goal, appended');

    const stray = await callTool(system, 'issue:182:describe:1', 'description_review', { id: versionId, findings: [] });
    assert.equal(stray.isError, true, 'only a check dispatch may report one');
    const wrongId = await callTool(system, 'issue:182:describe-check:1', 'description_review', {
      id: 'desc_nope',
      findings: [],
    });
    assert.equal(wrongId.isError, true, 'a version that is not this pull request’s is refused');
    assert.deepEqual(buildStateSnapshot(system).descriptionFeedback, [], 'unchecked raises nothing');

    const reported = await callTool(system, 'issue:182:describe-check:1', 'description_review', {
      id: versionId,
      findings: [
        { kind: 'contradicted', note: 'The cursor is written but never read — src/sync.ts:12.' },
        { kind: 'gap', note: 'The migration drops the old column.' },
      ],
    });
    assert.equal(reported.isError, false, reported.text);

    const feedback = buildStateSnapshot(system).descriptionFeedback;
    assert.equal(feedback.length, 1);
    assert.equal(feedback[0]!.prNumber, 1);
    assert.equal(feedback[0]!.contradicted, 1);
    assert.equal(feedback[0]!.gaps, 1);

    const read = await app.inject({ method: 'GET', url: '/api/prs/1/description' });
    const current = (read.json() as { current: { checkedAt: string | null; findings: unknown[] } }).current;
    assert.notEqual(current.checkedAt, null, 'the findings are on the pull request’s page');
    assert.equal(current.findings.length, 2);

    const dismissed = await app.inject({ method: 'POST', url: '/api/prs/1/description/dismiss' });
    assert.equal(dismissed.statusCode, 200, dismissed.body);
    assert.deepEqual(buildStateSnapshot(system).descriptionFeedback, [], 'left as is, it stops asking');
    const reread = await app.inject({ method: 'GET', url: '/api/prs/1/description' });
    const kept = (reread.json() as { current: { dismissedAt: string | null; findings: unknown[] } }).current;
    assert.notEqual(kept.dismissedAt, null);
    assert.equal(kept.findings.length, 2, 'the findings stay readable on the page');
    system.store.prDescriptions.recordCheck({
      id: versionId,
      findings: [{ kind: 'gap', note: 'The migration drops the old column.', question: null }],
    });
    assert.equal(
      buildStateSnapshot(system).descriptionFeedback.length,
      1,
      'a re-check is a new reading and asks again',
    );
    const stray404 = await app.inject({ method: 'POST', url: '/api/prs/999/description/dismiss' });
    assert.equal(stray404.statusCode, 400, 'a pull request with nothing to dismiss is refused');

    const clean = system.store.prDescriptions.appendDescription({
      originRef: 'issue:182:part:cursor',
      text: 'The cursor is now written; reading it back is the next part.',
      author: 'operator',
    });
    assert.deepEqual(buildStateSnapshot(system).descriptionFeedback, [], 'a rewrite takes the old findings with it');
    system.store.prDescriptions.recordCheck({ id: clean.id, findings: [] });
    assert.deepEqual(buildStateSnapshot(system).descriptionFeedback, [], 'a clean check raises nothing');
    assert.deepEqual(system.store.prDescriptions.uncheckedDescriptions(), [], 'and is not checked again');
  } finally {
    await app.close();
    system.store.close();
  }
});

// → docs/spec/pull-request-descriptions.md#a-description-written-on-the-provider-is-adopted
test('the text above the footer is read back as the description, whatever the provider did to it', () => {
  const footer = renderPrFooter({ issueNumber: 12, issueTitle: 'Resume the sync', position: 1, total: 1 });

  assert.equal(descriptionInBody(footer, footer), null, 'the footer alone carries no description');
  assert.equal(descriptionInBody('', footer), null);
  assert.equal(
    descriptionInBody(composeDescribedBody('The cursor is read back.', footer), footer),
    'The cursor is read back.',
    'a body the harness composed reads back as the text it was composed from',
  );
  assert.equal(
    descriptionInBody(`Written on GitHub.\r\n\r\n${footer.replace(/\n/g, '\r\n')}`, footer),
    'Written on GitHub.',
    'line endings are the provider\u2019s',
  );
  const reflowed = footer.replace('Relates to', 'Relates  to');
  assert.equal(
    descriptionInBody(`Written on Azure.\n\n${reflowed}`, footer),
    'Written on Azure.',
    'a footer somebody touched is still found by its rule and marker',
  );
  assert.equal(descriptionInBody('No footer at all.', footer), 'No footer at all.');
});

test('a description written straight onto the pull request is adopted, checked, and marked as a person\u2019s', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-desc-'));
  const sink = recordingSink();
  const system = manualSystem(dir, sink);
  try {
    system.connector.inject({ kind: 'new_issue', number: 182, title: 'Ticket sync rewrite', body: '' });
    await system.harness.runCycle('manual');
    seedParts(system);
    const opened = await callOpenPr(system, 'issue:182:part:cursor', { summary: 'read the cursor back' });
    assert.equal(opened.isError, false, opened.text);
    const tail = footerOf(sink.opened[0]!.body);
    system.connector.inject({ kind: 'new_pr', number: 1, title: 'read the cursor back', branch: 'issue/182/cursor' });
    system.connector.inject({ kind: 'pr_body_edited', prNumber: 1, body: tail });
    await system.harness.runCycle('manual');
    assert.equal(
      system.store.prDescriptions.currentDescription('issue:182:part:cursor'),
      null,
      'the footer alone is not a description',
    );

    system.connector.inject({
      kind: 'pr_body_edited',
      prNumber: 1,
      body: `A restart replays the whole feed, which is the bug people see.\r\n\r\n${tail}`,
    });
    await system.harness.runCycle('manual');

    const adopted = system.store.prDescriptions.currentDescription('issue:182:part:cursor');
    assert.equal(adopted?.text, 'A restart replays the whole feed, which is the bug people see.');
    assert.equal(adopted?.author, null, 'the provider does not say who edited a body');
    assert.deepEqual(buildStateSnapshot(system).undescribedParts, [], 'written on the provider is written');

    assert.equal(sink.bodies.length, 1, 'pushed back, reformatted');
    assert.equal(
      sink.bodies[0]!.body,
      composeDescribedBody('A restart replays the whole feed, which is the bug people see.', tail),
      'with the human mark between the text and the footer',
    );

    const check = findTask(system.store, (t) => t.originRef === 'issue:182:describe-check:1');
    assert.ok(check, 'checked against the diff exactly as one written in the cockpit');

    system.connector.inject({ kind: 'pr_body_edited', prNumber: 1, body: sink.bodies[0]!.body });
    await system.harness.runCycle('manual');
    assert.equal(
      system.store.prDescriptions.listDescriptionVersions('issue:182:part:cursor').length,
      1,
      'the harness\u2019s own push is never adopted back',
    );
    assert.equal(sink.bodies.length, 1);
  } finally {
    system.store.close();
  }
});

test('a stale world read is never taken for an edit', () => {
  const system = systemWith();
  try {
    const footer = renderPrFooter({ issueNumber: 182, issueTitle: 'Ticket sync rewrite', position: 1, total: 1 });
    system.store.prDescriptions.recordPrBody({ originRef: 'issue:182:part:cursor', prNumber: 1, tail: footer });
    const desk = new PrBodyEditDesk({ store: system.store });
    const pr = {
      id: 'pr_1',
      number: 1,
      title: 't',
      branch: 'b',
      ciStatus: 'passing' as const,
      unresolvedComments: [],
      body: composeDescribedBody('An old body from before the push.', footer),
    };

    desk.run({ takenAt: 'now', pullRequests: [pr], issues: [], staleSources: ['sourceControl:azure'] });
    assert.equal(system.store.prDescriptions.currentDescription('issue:182:part:cursor'), null);

    desk.run({ takenAt: 'now', pullRequests: [pr], issues: [] });
    assert.equal(
      system.store.prDescriptions.currentDescription('issue:182:part:cursor')?.text,
      'An old body from before the push.',
    );
  } finally {
    system.store.close();
  }
});

// → docs/spec/pull-request-descriptions.md#every-description-is-checked-without-asking
test('the check cap counts attempts on this version, not on every version of the pull request', async () => {
  const origin = 'issue:12:describe-check:40';
  const executed = (createdAt: string): Decision =>
    ({
      outcome: 'executed',
      action: { type: 'dispatch_code_agent', originRef: origin },
      createdAt,
    }) as unknown as Decision;
  const before = [1, 2, 3].map((n) => executed(`2026-07-28T10:0${n}:00.000Z`));
  const after = [1, 2, 3].map((n) => executed(`2026-07-28T11:0${n}:00.000Z`));
  const decide = (recentDecisions: Decision[]) =>
    new RuleDispatcher({ defaultBranch: 'main' }).decide({
      world: {
        takenAt: '2026-07-28T12:00:00.000Z',
        issues: [],
        pullRequests: [
          {
            id: 'pr_40',
            number: 40,
            title: 'PR 40',
            branch: 'feature/40',
            baseBranch: 'main',
            ciStatus: 'passing',
            unresolvedComments: [],
          },
        ],
      },
      tasks: [],
      agents: [],
      openEscalations: [],
      queuedJobs: [],
      agentHeadroom: 5,
      recentDecisions,
      uncheckedDescriptions: [
        {
          versionId: 'desc_4',
          originRef: 'issue:12:part:a',
          prNumber: 40,
          text: 'A fourth rewrite.',
          authoredAt: '2026-07-28T11:00:00.000Z',
        },
      ],
    });

  const fresh = await decide(before);
  assert.equal(
    fresh.actions.filter((a) => a.type === 'dispatch_code_agent' && a.originRef === origin).length,
    1,
    'three checks of earlier versions leave the new version its own attempts',
  );

  const spent = await decide([...before, ...after]);
  assert.equal(
    spent.actions.some((a) => a.type === 'dispatch_code_agent' && a.originRef === origin),
    false,
    'three attempts on this version still stop at the cap',
  );
  assert.ok(
    spent.actions.some((a) => a.type === 'escalate_to_human'),
    'and the operator is told',
  );
});

// → docs/spec/pull-request-descriptions.md#a-part-with-a-second-pull-request
test('a part’s second pull request starts undescribed, and the first one’s text is never read as its', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-desc-'));
  const sink = recordingSink();
  const system = manualSystem(dir, sink);
  const { app } = await buildApp(system);
  try {
    system.connector.inject({ kind: 'new_issue', number: 182, title: 'Ticket sync rewrite', body: '' });
    await system.harness.runCycle('manual');
    seedParts(system);

    const first = await callOpenPr(system, 'issue:182:part:cursor', { summary: 'read the cursor back' });
    assert.equal(first.isError, false, first.text);
    system.connector.inject({ kind: 'new_pr', number: 1, title: 'read the cursor back', branch: 'issue/182/cursor' });
    system.store.prDescriptions.appendDescription({
      originRef: 'issue:182:part:cursor',
      text: 'A restart replays the whole feed, which is the bug people see.',
      author: 'operator',
    });
    await system.harness.runCycle('manual');
    assert.deepEqual(
      sink.bodies.map((b) => b.prNumber),
      [1],
      'the first pull request carries what was written for it',
    );

    // The part is restarted, or its pull request was closed and the part went back to
    // `ready`: it opens a second one, and everything the first carried belongs to the first.
    const second = await callOpenPr(system, 'issue:182:part:cursor', { summary: 'read the cursor back again' });
    assert.equal(second.isError, false, second.text);
    const tail = footerOf(sink.opened[1]!.body);
    system.connector.inject({
      kind: 'new_pr',
      number: 2,
      title: 'read the cursor back again',
      branch: 'issue/182/cursor',
    });
    await system.harness.runCycle('manual');

    assert.deepEqual(
      system.store.prDescriptions.undescribedOpenParts().map((p) => [p.originRef, p.prNumber]),
      [['issue:182:part:cursor', 2]],
      'the new pull request is asked about, under its own number',
    );
    assert.equal(
      system.store.prDescriptions.currentDescription('issue:182:part:cursor'),
      null,
      'the first pull request’s text is not this one’s current description',
    );
    const page = await app.inject({ method: 'GET', url: '/api/prs/2/description' });
    assert.deepEqual(page.json(), {
      originRef: 'issue:182:part:cursor',
      current: null,
      versions: [],
      draft: null,
    });
    assert.deepEqual(
      sink.bodies.map((b) => b.prNumber),
      [1],
      'and nothing was written above the new pull request’s footer',
    );

    const handed = await app.inject({ method: 'POST', url: '/api/prs/2/description/handoff' });
    assert.equal(handed.statusCode, 200, 'the draft is offered, not refused as already described');

    const written = await app.inject({
      method: 'POST',
      url: '/api/prs/2/description',
      payload: { text: 'The cursor is read back at startup, so a restart resumes where it stopped.' },
    });
    assert.equal(written.statusCode, 200, written.body);
    await system.harness.runCycle('manual');

    assert.deepEqual(
      sink.bodies.map((b) => b.prNumber),
      [1, 2],
      'the new text reaches the new pull request, exactly once',
    );
    assert.match(sink.bodies[1]!.body, /^The cursor is read back at startup/);
    assert.ok(sink.bodies[1]!.body.endsWith(tail), 'above the footer the second open wrote');
    assert.deepEqual(
      system.store.prDescriptions.uncheckedDescriptions().map((d) => d.prNumber),
      [2],
      'and it is picked up for checking against that pull request’s diff',
    );

    // Append-only still: what shipped on the first pull request is kept, pinned to it.
    const kept = system.store.prDescriptions
      .listCheckedDescriptions()
      .concat(system.store.prDescriptions.listDescriptionVersions('issue:182:part:cursor'));
    assert.ok(
      kept.some((v) => v.text.startsWith('The cursor is read back at startup')),
      'the new version is the part’s chain now',
    );
    assert.equal(
      system.store.prDescriptions.listDescriptionVersions('issue:182:part:cursor').length,
      1,
      'and the first pull request’s version is no part of it',
    );
  } finally {
    await app.close();
    system.store.close();
  }
});

test('a version written before any pull request opened still reaches the first one', () => {
  const system = systemWith();
  try {
    const ref = 'issue:390:part:validate';
    // No body row yet, so the version is stamped with no pull request. The scope has to
    // read that as in-scope rather than out, or nothing written from the plan sheet ever ships.
    const early = system.store.prDescriptions.appendDescription({
      originRef: ref,
      text: 'Enqueue becomes the one place a payload is checked.',
      author: 'operator',
    });
    assert.equal(system.store.prDescriptions.currentDescription(ref)!.id, early.id);
    assert.deepEqual(system.store.prDescriptions.unpushedDescriptions(), [], 'nothing to push it to yet');

    system.store.prDescriptions.recordPrBody({ originRef: ref, prNumber: 413, tail: 'evidence' });

    assert.deepEqual(
      system.store.prDescriptions.unpushedDescriptions().map((d) => d.prNumber),
      [413],
      'the open is what makes it pushable, and it is the pull request it is pushed to',
    );
    assert.equal(system.store.prDescriptions.currentDescription(ref)!.id, early.id);
    assert.deepEqual(system.store.prDescriptions.undescribedOpenParts(), [], 'written is written');

    // A second open pins it to 413 and leaves the new pull request undescribed.
    system.store.prDescriptions.recordPrBody({ originRef: ref, prNumber: 414, tail: 'evidence' });
    assert.equal(system.store.prDescriptions.currentDescription(ref), null);
    assert.deepEqual(
      system.store.prDescriptions.undescribedOpenParts().map((p) => p.prNumber),
      [414],
    );

    // A repeat open of the same pull request is a no-op, so a live chain is never stranded.
    const written = system.store.prDescriptions.appendDescription({
      originRef: ref,
      text: 'Mine.',
      author: 'operator',
    });
    assert.equal(written.version, 2, 'the version counts the part’s whole chain, so the unique index holds');
    assert.equal(written.supersedes, null, 'and supersedes nothing, because this pull request had nothing');
    system.store.prDescriptions.recordPrBody({ originRef: ref, prNumber: 414, tail: 'evidence' });
    assert.equal(system.store.prDescriptions.currentDescription(ref)!.id, written.id);
    assert.deepEqual(
      system.store.prDescriptions.unpushedDescriptions().map((d) => d.prNumber),
      [414],
    );
  } finally {
    system.store.close();
  }
});

test('re-recording the same pull request leaves the ask’s age alone', () => {
  const system = systemWith();
  try {
    const ref = 'issue:390:part:validate';
    system.store.prDescriptions.recordPrBody({ originRef: ref, prNumber: 413, tail: 'evidence' });
    const first = system.store.prDescriptions.undescribedOpenParts()[0]!.openedAt;

    // The describe ask is aged by this stamp, so a repeat open_pr for the same pull
    // request must not push the ask back to the front of the queue.
    system.store.prDescriptions.recordPrBody({ originRef: ref, prNumber: 413, tail: 'longer evidence' });
    const again = system.store.prDescriptions.undescribedOpenParts()[0]!;
    assert.equal(again.openedAt, first, 'the same pull request opened once');
    assert.equal(again.prNumber, 413);

    system.store.prDescriptions.recordPrBody({ originRef: ref, prNumber: 414, tail: 'evidence' });
    const moved = system.store.prDescriptions.undescribedOpenParts()[0]!;
    assert.equal(moved.prNumber, 414);
    assert.ok(moved.openedAt >= first, 'a different pull request opened when it opened');
  } finally {
    system.store.close();
  }
});

function footerOf(body: string): string {
  const end = '<!-- /lubbdubb:plan -->';
  const at = body.indexOf(end);
  return at < 0 ? body : body.slice(at + end.length).trim();
}
