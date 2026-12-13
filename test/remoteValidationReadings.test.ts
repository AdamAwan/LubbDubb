import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { buildSystem, type System } from './support/system.js';
import { loadConfig } from './support/config.js';
import { Store } from '../src/store/store.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { FakeStateReader } from '../src/validation/remote/fakeStateReader.js';
import { FakeTenantKeeper } from '../src/validation/remote/fakeTenantKeeper.js';
import { FakeEnvironmentProber } from '../src/environments/fakeProber.js';
import { FakeEnvironmentObserver } from '../src/environments/fakeObserver.js';
import { RuleDispatcher } from '../src/dispatcher/ruleDispatcher.js';
import type { DispatchContext } from '../src/dispatcher/dispatcher.js';
import type { EnvironmentConfig } from '../src/environments/policy.js';
import type { Issue, IssueDelivery, RemoteReading, ValidationCheckInput, ValidationStep } from '../src/types.js';

/*
 * Folding the report into readings, and saying so.
 * → docs/spec/remote-validation.md#the-report-is-the-only-source-of-row-outcomes
 *
 * Every system here injects `FakeStateReader`, `FakeTenantKeeper`, `FakeEnvironmentProber` and
 * `FakeWorktreeManager`. The defaults are the command implementations and the real worktree manager,
 * so a test that configures a `validate` block and injects none of them queries somebody's
 * environment out of a lease cut in your own checkout — and passes while doing it. The harness
 * spawns no browser command at all now: the run agent invokes the project's own three in its pinned
 * checkout, so there is no runner seam left to inject.
 */

const DEPLOYED = 'bbbbbbb2222222222222222222222222222222bb';
const MOVED = 'ccccccc3333333333333333333333333333333cc';
const LANDED = 'aaaaaaa1111111111111111111111111111111aa';
const AREA = 'checkout with a saved card';
const OTHER_AREA = 'the order history';

const ACCEPTANCE: EnvironmentConfig = {
  name: 'acceptance',
  at: './scripts/deployed-sha.sh acceptance',
  validate: {
    permits: ['check'],
    tenant: 'validation-customer-1',
    browser: {
      runner: 'npm run e2e -- --project=validation',
      listSelectors: 'npm run e2e -- --project=validation --list',
      profile: 'acc-uk',
      publishArtefacts: './scripts/publish-report.sh',
    },
  },
};

function check(id: string, title: string): ValidationCheckInput {
  return {
    id,
    seq: 1,
    title,
    do: 'Place one',
    expect: 'It places',
    proof: null,
    uses: [],
    covers: [],
    fleetCandidate: false,
    candidateWhy: null,
  };
}

const CHECK = check('an-order-places', 'An order still places end to end');
const SECOND = check('history-loads', 'The order history still loads');

function issue(): Issue {
  return {
    id: 'i12',
    number: 12,
    title: 'Ship the channel',
    body: 'orders should carry a channel',
    labels: [],
    state: 'open',
    linkedPrNumber: null,
  };
}

function delivered(): IssueDelivery {
  return {
    originRef: 'issue:12',
    summary: 'PR #40 landed it',
    detail: null,
    by: 'assessor',
    agentId: 'a1',
    taskId: 't1',
    decidedAt: '2026-09-08T12:00:00.000Z',
    updatedAt: '2026-09-08T12:00:00.000Z',
  };
}

interface Bench {
  sys: System;
  dir: string;
  file: string;
  heads: Record<string, string[]>;
  close(): void;
}

function bench(environments: EnvironmentConfig[] = [ACCEPTANCE]): Bench {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-remote-readings-'));
  const file = join(dir, 'harness.db');
  const heads: Record<string, string[]> = { acceptance: [DEPLOYED] };
  const sys = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: file,
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      environments,
    }),
    {
      worktrees: new FakeWorktreeManager(),
      stateReader: new FakeStateReader({}),
      tenants: new FakeTenantKeeper(),
      environmentProber: new FakeEnvironmentProber(heads),
      environmentObserver: new FakeEnvironmentObserver(),
      gitObserver: new FakeGitObserver().setContains(DEPLOYED, LANDED, true),
      projectConfigFile: join(dir, 'absent.json'),
      errorMirror: () => {},
    },
  );
  return { sys, dir, file, heads, close: () => sys.store.close() };
}

/**
 * An area, where an area lives: a `suite` step of the check's own test plan. There is no column to
 * write — the row still holds one and nothing reads it — so a test that wrote that column instead
 * would set up a check the run declares no area for and pass on the silence.
 */
function setArea(file: string, checkId: string, area: string): void {
  const db = new Database(file);
  try {
    db.prepare(`UPDATE validation_checks SET steps=? WHERE origin_ref=? AND id=?`).run(
      JSON.stringify([suiteStep(area)]),
      'issue:12',
      checkId,
    );
  } finally {
    db.close();
  }
}

/**
 * One `browser` step the fleet carries, which is the whole of how a check becomes the run agent's own
 * to drive: no area, no script, and a browser on the launch.
 */
function setDriven(file: string, checkId: string, what: string): void {
  const db = new Database(file);
  try {
    db.prepare(`UPDATE validation_checks SET steps=? WHERE origin_ref=? AND id=?`).run(
      JSON.stringify([
        {
          kind: 'browser',
          do: what,
          area: null,
          expects: null,
          when: 'inline',
          script: null,
          scriptSweptAt: null,
          actor: 'fleet',
          why: null,
        } satisfies ValidationStep,
      ]),
      'issue:12',
      checkId,
    );
  } finally {
    db.close();
  }
}

/** One `suite` step the fleet carries, which is the whole of how a check comes to have an area. */
function suiteStep(area: string): ValidationStep {
  return {
    kind: 'suite',
    do: `Run the ${area} area of the project’s own suite.`,
    area,
    expects: null,
    when: 'inline',
    script: null,
    scriptSweptAt: null,
    actor: 'fleet',
    why: null,
  };
}

/** A delivered, landed and sheeted goal, with one confirmed `check` row the pre-flight matched. */
function seed(b: Bench, rows: { check: ValidationCheckInput; area: string; matched: number | null }[]): string {
  const { store } = b.sys;
  store.validation.ingestValidation('issue:12', {
    checks: rows.map((r) => r.check),
    resources: [],
    supersededReason: '',
    amendNote: '',
  });
  store.verdicts.recordDelivery({ originRef: 'issue:12', summary: 'PR #40 landed it', by: 'assessor' });
  store.environments.recordGoalLanding({ prNumber: 40, goalRef: 'issue:12', sha: LANDED, mergedAt: null });
  store.remoteValidation.openRemoteSheet({ goalRef: 'issue:12', environment: 'acceptance' });
  store.remoteValidation.saveRemoteSheetRows(
    'issue:12',
    'acceptance',
    rows.map((r, at) => ({
      rowId: `check:${r.check.id}`,
      kind: 'check' as const,
      seq: at + 1,
      title: r.check.title,
      sourceId: r.check.id,
      selected: true,
      blockedReason: null,
      awaitingApproval: false,
      matched: r.matched,
      idleReason: null,
    })),
  );
  for (const r of rows) setArea(b.file, r.check.id, r.area);
  const { run } = store.remoteValidation.beginRemoteRun({
    goalRef: 'issue:12',
    environment: 'acceptance',
    tenant: 'validation-customer-1',
    startedSha: DEPLOYED,
  });
  assert.ok(run, 'the press opened a run');
  return run.id;
}

interface TestLine {
  selector: string;
  status: string;
  retries?: number;
  durationMs?: number;
  note?: string;
}

function report(b: Bench, tests: TestLine[], name = 'results.json'): string {
  const path = join(b.dir, name);
  writeFileSync(path, JSON.stringify(tests), 'utf8');
  return path;
}

function reading(b: Bench, checkId: string): RemoteReading {
  const found = b.sys.store.remoteValidation
    .listRemoteReadings()
    .filter((r) => r.rowId === `check:${checkId}`)
    .at(-1);
  assert.ok(found, `a reading landed on ${checkId}`);
  return found;
}

/** A second press, on the same sheet and the same tenant. */
function run(b: Bench): string {
  const { run: opened } = b.sys.store.remoteValidation.beginRemoteRun({
    goalRef: 'issue:12',
    environment: 'acceptance',
    tenant: 'validation-customer-1',
    startedSha: DEPLOYED,
  });
  assert.ok(opened, 'the press opened a run');
  return opened.id;
}

async function settle(b: Bench, runId: string, path: string, artefacts: string | null = null): Promise<void> {
  const settled = await b.sys.remoteReadings.settle(runId, { reportPath: path, artefacts });
  assert.equal(settled.ok, true, settled.ok ? '' : settled.error);
}

/* ── the report is the only source of row outcomes ───────────────────────────────────────────── */

test('a non-zero exit over a report full of passes yields passes', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 2 }]);
    // The invocation exited non-zero in the agent's own checkout. One invocation carries many rows
    // and one code, so nothing here may read it — and nothing here can: the harness never sees it.

    await settle(
      b,
      runId,
      report(b, [
        { selector: AREA, status: 'passed' },
        { selector: AREA, status: 'passed' },
      ]),
    );

    assert.equal(reading(b, CHECK.id).outcome, 'passed');
    assert.equal(b.sys.store.validation.listValidationChecks('issue:12')[0]?.state, 'passed');
  } finally {
    b.close();
  }
});

test('a zero exit over a report full of failures yields failures', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 2 }]);
    await settle(
      b,
      runId,
      report(b, [
        { selector: AREA, status: 'failed' },
        { selector: AREA, status: 'passed' },
      ]),
    );

    assert.equal(reading(b, CHECK.id).outcome, 'failed', 'and a clean exit decides nothing either');
    assert.equal(b.sys.store.validation.listValidationChecks('issue:12')[0]?.state, 'failed');
  } finally {
    b.close();
  }
});

test('the matched count is the pre-flight’s listing, never the report’s own arithmetic', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 4 }]);
    // Two passes in the report, four matched by the listing. Counted off the report this reads as a
    // clean pass; counted off the listing it is the narrowing case, which is what it is.
    await settle(
      b,
      runId,
      report(b, [
        { selector: AREA, status: 'passed' },
        { selector: AREA, status: 'passed' },
      ]),
    );

    const read = reading(b, CHECK.id);
    assert.equal(read.outcome, 'blocked');
    assert.equal(read.rows, 4, 'the matched count on the reading is the row’s, which the pre-flight wrote');
    assert.equal(read.executed, 2, 'and executed is the report’s');
    assert.match(read.detail ?? '', /matched 4 tests .* and only 2 ran/);
    assert.equal(
      b.sys.store.validation.listValidationChecks('issue:12')[0]?.state,
      'unrun',
      'a blocked row writes nothing',
    );
  } finally {
    b.close();
  }
});

test('a selector the report names no test under is blocked, never passed', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 2 }]);
    await settle(b, runId, report(b, [{ selector: OTHER_AREA, status: 'passed' }]));

    const read = reading(b, CHECK.id);
    assert.equal(read.outcome, 'blocked');
    assert.match(read.detail ?? '', /names no test under/);
    assert.match(read.detail ?? '', /never a pass/);
  } finally {
    b.close();
  }
});

test('a row whose matched count is zero is blocked rather than quietly clean', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 0 }]);
    await settle(b, runId, report(b, [{ selector: AREA, status: 'passed' }]));

    assert.equal(reading(b, CHECK.id).outcome, 'blocked');
    assert.match(reading(b, CHECK.id).detail ?? '', /no listing attributes a test to/);
    assert.match(
      reading(b, CHECK.id).detail ?? '',
      /the runner offers nothing under this area/,
      'zero is the listing having been taken and having found nothing, which is the half of the reason that fits',
    );
  } finally {
    b.close();
  }
});

test('tests skipped because a dependency failed are blocked, never failed', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 3 }]);
    await settle(
      b,
      runId,
      report(b, [
        { selector: AREA, status: 'skipped', note: 'the auth-setup project failed' },
        { selector: AREA, status: 'skipped', note: 'the auth-setup project failed' },
        { selector: AREA, status: 'skipped', note: 'the auth-setup project failed' },
      ]),
    );

    const read = reading(b, CHECK.id);
    assert.equal(read.outcome, 'blocked', 'that is what a failed auth-setup project looks like');
    assert.equal(read.executed, 0);
    assert.match(read.detail ?? '', /auth-setup project failed/, 'and the report is what distinguishes it');
    assert.equal(b.sys.store.validation.listValidationChecks('issue:12')[0]?.state, 'unrun');
  } finally {
    b.close();
  }
});

test('a row the agent reported blocked with no note is blocked, and says it gave no reason', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 1 }]);
    await settle(b, runId, report(b, [{ selector: AREA, status: 'blocked' }]));

    const read = reading(b, CHECK.id);
    assert.equal(read.outcome, 'blocked', 'an explicit blocked is never read as a skip');
    assert.equal(read.executed, 0, 'a blocked row ran nothing');
    assert.match(read.detail ?? '', /it gave no reason/);
    assert.equal(b.sys.store.validation.listValidationChecks('issue:12')[0]?.state, 'unrun');
  } finally {
    b.close();
  }
});

test('a report that omits the tests a failed dependency held names that failure, not a renamed area', async () => {
  // A runner mapping its own report one-to-one drops the projects it never reached rather than
  // reporting them skipped, so this arrives at the zero-match arm rather than the narrowing one.
  // The harness cannot know the suite's dependency graph; a failure under another selector is the
  // only evidence of one it has, and naming it beats reporting a deleted spec.
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 1 }]);
    await settle(b, runId, report(b, [{ selector: OTHER_AREA, status: 'failed' }]));

    const read = reading(b, CHECK.id);
    assert.equal(read.outcome, 'blocked');
    assert.match(read.detail ?? '', /names no test under/);
    assert.match(read.detail ?? '', new RegExp(`\`${OTHER_AREA}\` did`), 'the failure elsewhere is named');
    assert.match(read.detail ?? '', /failed dependency/);
    assert.equal(b.sys.store.validation.listValidationChecks('issue:12')[0]?.state, 'unrun');
  } finally {
    b.close();
  }
});

test('a retried pass is a pass, and the row records that it was retried', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 2 }]);
    await settle(
      b,
      runId,
      report(b, [
        { selector: AREA, status: 'passed', retries: 2, durationMs: 41_000 },
        { selector: AREA, status: 'passed', retries: 0, durationMs: 9_000 },
      ]),
      'https://reports.example.com/run/9f2c',
    );

    const read = reading(b, CHECK.id);
    assert.equal(read.outcome, 'passed', 'retry policy belongs to the project’s runner config');
    assert.equal(read.retries, 2, 'and repeated retries on one area are a signal about the spec');
    assert.equal(read.durationMs, 50_000);
    assert.equal(read.executed, 2);
    assert.equal(read.artefacts, 'https://reports.example.com/run/9f2c');
    assert.match(read.detail ?? '', /after 2 retries/);
  } finally {
    b.close();
  }
});

/* ── the environment-moved asymmetry ─────────────────────────────────────────────────────────── */

test('an environment that moved under the run blocks a failure', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 1 }]);
    b.heads['acceptance'] = [MOVED];
    await settle(b, runId, report(b, [{ selector: AREA, status: 'failed' }]));

    const read = reading(b, CHECK.id);
    assert.equal(read.outcome, 'blocked', 'the thing under test changed underneath the run');
    assert.equal(read.startedSha, DEPLOYED);
    assert.equal(read.endedSha, MOVED, 'and the row records which commits it straddled');
    assert.match(read.detail ?? '', /moved under this run/);
    assert.equal(
      b.sys.store.validation.listValidationChecks('issue:12')[0]?.state,
      'unrun',
      'a blocked row writes nothing on the check',
    );
  } finally {
    b.close();
  }
});

test('an environment that moved under the run leaves a pass a pass', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 1 }]);
    b.heads['acceptance'] = [MOVED];
    await settle(b, runId, report(b, [{ selector: AREA, status: 'passed' }]));

    const read = reading(b, CHECK.id);
    assert.equal(read.outcome, 'passed', 'a journey that completed completed');
    assert.equal(read.startedSha, DEPLOYED);
    assert.equal(read.endedSha, MOVED, 'and it records the same two commits');
    assert.equal(b.sys.store.validation.listValidationChecks('issue:12')[0]?.state, 'passed');
    assert.equal(b.sys.store.validation.listValidationChecks('issue:12')[0]?.resultBy, 'spec');
  } finally {
    b.close();
  }
});

test('a later run supersedes rather than deletes, and every reading carries the run’s commits', async () => {
  const b = bench();
  try {
    const first = seed(b, [{ check: CHECK, area: AREA, matched: 1 }]);
    await settle(b, first, report(b, [{ selector: AREA, status: 'failed' }], 'first.json'));
    const { run: second } = b.sys.store.remoteValidation.beginRemoteRun({
      goalRef: 'issue:12',
      environment: 'acceptance',
      tenant: 'validation-customer-1',
      startedSha: DEPLOYED,
    });
    assert.ok(second);
    await settle(b, second.id, report(b, [{ selector: AREA, status: 'passed' }], 'second.json'));

    const readings = b.sys.store.remoteValidation.listRemoteReadings();
    assert.deepEqual(
      readings.map((r) => r.outcome),
      ['failed', 'passed'],
      'the first reading is still there — append-only, superseded rather than deleted',
    );
    for (const read of readings) {
      assert.equal(read.startedSha, DEPLOYED);
      assert.equal(read.endedSha, DEPLOYED, 'a reading with no commit beside it is of a product nobody can name');
    }
    assert.equal(b.sys.store.remoteValidation.getRemoteRun(first)?.reportPath?.endsWith('first.json'), true);
    assert.equal(b.sys.store.remoteValidation.getRemoteRun(second.id)?.status, 'ended');
  } finally {
    b.close();
  }
});

/* ── the reading an agent produced ───────────────────────────────────────────────────────────── */

test('a reading the run’s own agent produced is `agent`, and never `spec`', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: null }]);
    setDriven(b.file, CHECK.id, 'Place an order with a saved card, then open the receipt.');

    await settle(b, runId, report(b, [{ selector: CHECK.id, status: 'passed' }]));

    const check = b.sys.store.validation.listValidationChecks('issue:12')[0];
    assert.equal(check?.state, 'passed');
    assert.equal(check?.resultBy, 'agent', 'the fleet, unattended, at a browser');
    assert.notEqual(check?.resultBy, 'spec', 'nothing reviewed what it did, and the sheet says which it was');
    assert.equal(reading(b, CHECK.id).outcome, 'passed');
  } finally {
    b.close();
  }
});

test('a driven row reports under the check’s own id, and one that reported nothing is blocked', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: null }]);
    setDriven(b.file, CHECK.id, 'Place an order with a saved card.');

    await settle(b, runId, report(b, [{ selector: 'some other row', status: 'passed' }]));

    const read = reading(b, CHECK.id);
    assert.equal(read.outcome, 'blocked', 'an agent that never reached the page looks identical from here');
    assert.match(read.detail ?? '', /reported nothing under its own id/);
    assert.equal(
      b.sys.store.validation.listValidationChecks('issue:12')[0]?.state,
      'unrun',
      'and a blocked row writes nothing on the check',
    );
  } finally {
    b.close();
  }
});

test('an agent’s reading and a spec’s never overwrite each other, in either direction', async () => {
  const b = bench();
  try {
    // A spec's reading stands, and a run that drove the check itself does not replace it: an operator
    // counting green rows must never be told a reviewed spec and an agent's afternoon are one thing.
    const first = seed(b, [{ check: CHECK, area: AREA, matched: 1 }]);
    await settle(b, first, report(b, [{ selector: AREA, status: 'passed' }], 'spec.json'));
    assert.equal(b.sys.store.validation.listValidationChecks('issue:12')[0]?.resultBy, 'spec');

    setDriven(b.file, CHECK.id, 'Place an order with a saved card.');
    const second = run(b);
    await settle(b, second, report(b, [{ selector: CHECK.id, status: 'failed' }], 'agent.json'));

    const kept = b.sys.store.validation.listValidationChecks('issue:12')[0];
    assert.equal(kept?.state, 'passed', 'the spec’s reading is kept');
    assert.equal(kept?.resultBy, 'spec');
    assert.match(reading(b, CHECK.id).detail ?? '', /not written onto the goal's own check/);

    // And the other way: an agent's reading stands against a later spec run.
    b.sys.store.validation.recordValidationResult('issue:12', CHECK.id, {
      state: 'passed',
      note: 'I drove it and it placed',
      by: 'agent',
    });
    setArea(b.file, CHECK.id, AREA);
    const third = run(b);
    await settle(b, third, report(b, [{ selector: AREA, status: 'failed' }], 'spec-again.json'));

    const still = b.sys.store.validation.listValidationChecks('issue:12')[0];
    assert.equal(still?.resultBy, 'agent', 'and a reviewed spec does not quietly take an agent’s row either');
    assert.equal(still?.state, 'passed');
  } finally {
    b.close();
  }
});

test('a second driven run replaces its own instrument’s reading, which is the one case it may', async () => {
  const b = bench();
  try {
    const first = seed(b, [{ check: CHECK, area: AREA, matched: null }]);
    setDriven(b.file, CHECK.id, 'Place an order with a saved card.');
    await settle(b, first, report(b, [{ selector: CHECK.id, status: 'passed' }], 'one.json'));
    assert.equal(b.sys.store.validation.listValidationChecks('issue:12')[0]?.resultBy, 'agent');

    await settle(b, run(b), report(b, [{ selector: CHECK.id, status: 'failed' }], 'two.json'));

    const settled = b.sys.store.validation.listValidationChecks('issue:12')[0];
    assert.equal(settled?.state, 'failed');
    assert.equal(settled?.resultBy, 'agent');
  } finally {
    b.close();
  }
});

/* ── what a spec reading may write on ────────────────────────────────────────────────────────── */

test('a run writes on an unrun check, and again on one whose last reading was its own', async () => {
  const b = bench();
  try {
    const first = seed(b, [{ check: CHECK, area: AREA, matched: 1 }]);
    await settle(b, first, report(b, [{ selector: AREA, status: 'passed' }], 'first.json'));
    assert.equal(b.sys.store.validation.listValidationChecks('issue:12')[0]?.resultBy, 'spec');

    const { run: second } = b.sys.store.remoteValidation.beginRemoteRun({
      goalRef: 'issue:12',
      environment: 'acceptance',
      tenant: 'validation-customer-1',
      startedSha: DEPLOYED,
    });
    assert.ok(second);
    await settle(b, second.id, report(b, [{ selector: AREA, status: 'failed' }], 'second.json'));

    const settled = b.sys.store.validation.listValidationChecks('issue:12')[0];
    assert.equal(settled?.state, 'failed', 'a spec reading may replace a spec reading');
    assert.equal(settled?.resultBy, 'spec');
  } finally {
    b.close();
  }
});

for (const by of ['operator', 'agent', 'desktop'] as const) {
  test(`a run does not overwrite a reading ${by} took, and the sheet says whose it is not replacing`, async () => {
    const b = bench();
    try {
      const runId = seed(b, [{ check: CHECK, area: AREA, matched: 1 }]);
      b.sys.store.validation.recordValidationResult('issue:12', CHECK.id, {
        state: 'passed',
        note: 'I placed one and it placed',
        by,
      });

      await settle(b, runId, report(b, [{ selector: AREA, status: 'failed' }]));

      const kept = b.sys.store.validation.listValidationChecks('issue:12')[0];
      assert.equal(kept?.state, 'passed', 'a reading somebody took is theirs');
      assert.equal(kept?.resultBy, by);
      assert.equal(kept?.resultNote, 'I placed one and it placed');

      const read = reading(b, CHECK.id);
      assert.equal(read.outcome, 'failed', 'the row still ran and the reading still landed on the sheet');
      assert.match(read.detail ?? '', /not written onto the goal's own check/);
      assert.match(read.detail ?? '', /The sheet keeps this one instead/);
    } finally {
      b.close();
    }
  });
}

test('a blocked row writes nothing at all on the check', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 1 }]);
    await settle(b, runId, join(b.dir, 'a-report-that-is-not-there.json'));

    const read = reading(b, CHECK.id);
    assert.equal(read.outcome, 'blocked');
    assert.match(read.detail ?? '', /could not be opened/);
    const check = b.sys.store.validation.listValidationChecks('issue:12')[0];
    assert.equal(check?.state, 'unrun');
    assert.equal(check?.resultBy, null, 'no reading was taken, so nothing is attributed to anybody');
  } finally {
    b.close();
  }
});

test('a check that names no area is a person’s, and a run writes nothing on it', async () => {
  const b = bench();
  try {
    const { store } = b.sys;
    store.validation.ingestValidation('issue:12', {
      checks: [CHECK],
      resources: [],
      supersededReason: '',
      amendNote: '',
    });
    store.verdicts.recordDelivery({ originRef: 'issue:12', summary: 'PR #40 landed it', by: 'assessor' });
    store.remoteValidation.openRemoteSheet({ goalRef: 'issue:12', environment: 'acceptance' });
    store.remoteValidation.saveRemoteSheetRows('issue:12', 'acceptance', [
      {
        rowId: `check:${CHECK.id}`,
        kind: 'check',
        seq: 1,
        title: CHECK.title,
        sourceId: CHECK.id,
        selected: true,
        blockedReason: null,
        awaitingApproval: false,
        matched: null,
        idleReason: null,
      },
    ]);
    const { run } = store.remoteValidation.beginRemoteRun({
      goalRef: 'issue:12',
      environment: 'acceptance',
      tenant: 'validation-customer-1',
      startedSha: DEPLOYED,
    });
    assert.ok(run);
    await settle(b, run.id, report(b, [{ selector: AREA, status: 'failed' }]));

    assert.deepEqual(
      store.remoteValidation.listRemoteReadings(),
      [],
      'the pre-flight asks a runner about areas, and this declares none',
    );
    assert.equal(store.validation.listValidationChecks('issue:12')[0]?.state, 'unrun');
    assert.equal(store.remoteValidation.getRemoteRun(run.id)?.status, 'ended', 'and the run is still settled');
  } finally {
    b.close();
  }
});

/* ── what a finding does, and what it must never do ──────────────────────────────────────────── */

test('a failed row reaches rule validation-failed through the ordinary failed reading', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 1 }]);
    await settle(b, runId, report(b, [{ selector: AREA, status: 'failed' }]));

    const ctx: DispatchContext = {
      world: { takenAt: '2026-09-08T12:00:00.000Z', pullRequests: [], issues: [issue()] },
      tasks: [],
      agents: [],
      openEscalations: [],
      queuedJobs: [],
      recentDecisions: [],
      agentHeadroom: 3,
      deliveries: [delivered()],
      validationChecks: b.sys.store.validation.listValidationChecks('issue:12'),
    };
    const { actions } = await new RuleDispatcher({ defaultBranch: 'main' }).decide(ctx);
    assert.equal(
      actions.some((a) => a.rule === 'validation-failed' && a.type === 'dispatch_code_agent'),
      true,
      'nothing new routes it — it is the ordinary failed reading',
    );
  } finally {
    b.close();
  }
});

test('a failed row is never a shortfall, never an issue verdict, never a WorldEvent', async () => {
  const b = bench();
  try {
    const { store } = b.sys;
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 1 }]);
    await b.sys.harness.runCycle('manual');
    const events = store.world.listWorldEvents(50).length;

    await settle(b, runId, report(b, [{ selector: AREA, status: 'failed' }]));
    await b.sys.harness.runCycle('manual');

    assert.equal(
      store.world.listWorldEvents(50).length,
      events,
      'a reading written as one un-parks the goal it reported on',
    );
    assert.deepEqual(store.watches.listWatchReadings(), [], 'and a window’s evidence is on the window’s clock');
    assert.equal(
      store.verdicts.getShortfall('issue:12'),
      null,
      'a shortfall would clear the delivery row that parks the goal',
    );
    assert.notEqual(store.verdicts.getDelivery('issue:12'), null, 'so the goal stays delivered, and parked');
    assert.equal(
      store.verdicts.getIssueConclusion('issue:12'),
      null,
      'the four verdict kinds are conclusion, delivery, shortfall and appraisal',
    );
    assert.equal(store.verdicts.getAppraisal('issue:12'), null);

    const validate = store.humanTasks.listHumanTasksOfKind('validate').find((t) => t.originRef === 'issue:12');
    assert.ok(validate, 'the validate bench row is the one surface a reading moves');
    assert.notEqual(validate.status, 'declined', 'and it is not declined by a reading taken for it');
    const closeOut = store.humanTasks.listHumanTasksOfKind('close_out').find((t) => t.originRef === 'issue:12');
    assert.equal(closeOut?.status ?? 'open', 'open', 'the close-out obligation stays open');
  } finally {
    b.close();
  }
});

/* ── the reading vocabulary on the check ─────────────────────────────────────────────────────── */

test('rowToCheck narrows an unrecognised result_by to attributed to nobody, rather than throwing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-remote-resultby-'));
  const file = join(dir, 'harness.db');
  const store = new Store(file);
  try {
    store.validation.ingestValidation('issue:12', {
      checks: [CHECK],
      resources: [],
      supersededReason: '',
      amendNote: '',
    });
    store.validation.recordValidationResult('issue:12', CHECK.id, { state: 'passed', note: 'by hand', by: 'operator' });
  } finally {
    store.close();
  }

  const db = new Database(file);
  try {
    // `resultBy` gains `spec` with no migration: the column exists and only gains a value it may
    // hold. What that costs is a build meeting a word it does not know, which must read as
    // attributed to nobody rather than throw.
    db.prepare(`UPDATE validation_checks SET result_by='oracle' WHERE origin_ref=? AND id=?`).run('issue:12', CHECK.id);
  } finally {
    db.close();
  }

  const reopened = new Store(file);
  try {
    const check = reopened.validation.listValidationChecks('issue:12')[0];
    assert.equal(check?.state, 'passed', 'the reading itself still reads');
    assert.equal(check?.resultBy, null, 'and nobody is credited with it');
  } finally {
    reopened.close();
  }
});

test('a check whose steps name no area is read against nothing, and the run still settles', async () => {
  const b = bench();
  try {
    const runId = seed(b, [{ check: CHECK, area: AREA, matched: 1 }]);
    // The area goes, the way an amendment takes one: the `suite` step is dropped from the plan.
    const db = new Database(b.file);
    try {
      db.prepare(`UPDATE validation_checks SET steps=NULL WHERE origin_ref=? AND id=?`).run('issue:12', CHECK.id);
    } finally {
      db.close();
    }
    await settle(b, runId, report(b, [{ selector: AREA, status: 'passed' }]));
    assert.deepEqual(
      b.sys.store.remoteValidation.listRemoteReadings(),
      [],
      'a report is read against the area the check’s own steps name, and this names none',
    );
    assert.equal(b.sys.store.remoteValidation.getRemoteRun(runId)?.status, 'ended', 'and the run is still settled');
  } finally {
    b.close();
  }
});

test('all confirmed rows in one invocation are folded row by row out of the one report', async () => {
  const b = bench();
  try {
    const runId = seed(b, [
      { check: CHECK, area: AREA, matched: 1 },
      { check: SECOND, area: OTHER_AREA, matched: 1 },
    ]);
    await settle(
      b,
      runId,
      report(b, [
        { selector: AREA, status: 'passed' },
        { selector: OTHER_AREA, status: 'failed' },
      ]),
    );

    assert.equal(reading(b, CHECK.id).outcome, 'passed');
    assert.equal(reading(b, SECOND.id).outcome, 'failed', 'one code could never have said both');
    const checks = b.sys.store.validation.listValidationChecks('issue:12');
    assert.equal(checks.find((c) => c.id === CHECK.id)?.state, 'passed');
    assert.equal(checks.find((c) => c.id === SECOND.id)?.state, 'failed');
    for (const c of checks) assert.equal(c.resultBy, 'spec');
  } finally {
    b.close();
  }
});
