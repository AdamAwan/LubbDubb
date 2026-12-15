import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSystem, type System } from './support/system.js';
import { loadConfig } from './support/config.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { FakeStateReader } from '../src/validation/remote/fakeStateReader.js';
import { FakeTenantKeeper } from '../src/validation/remote/fakeTenantKeeper.js';
import { FakeEnvironmentProber } from '../src/environments/fakeProber.js';
import { FakeEnvironmentObserver } from '../src/environments/fakeObserver.js';
import { brokenBundle } from '../src/validation/local/policy.js';
import { configuredRemoteRunBriefs } from '../src/validation/remote/briefing.js';
import type { EnvironmentConfig } from '../src/environments/policy.js';
import type { ErrorLogEntry } from '../src/types.js';
import type { ValidationCheckInput } from '../src/types.js';

/*
 * A browser config that uses the bundled server, on a machine where the bundle does not resolve,
 * never reaches an agent. → docs/spec/validation.md#the-browser
 */

const REASON = "Cannot find package '@playwright/mcp'";
const MESSAGE = brokenBundle(REASON);
const COMMIT = 'a'.repeat(40);
const LANDED = 'aaaaaaa1111111111111111111111111111111aa';
const DEPLOYED = 'bbbbbbb2222222222222222222222222222222bb';
const GOAL = 'issue:12';

const ACCEPTANCE: EnvironmentConfig = {
  name: 'acceptance',
  at: './scripts/deployed-sha.sh acceptance',
  validate: {
    permits: ['check'],
    tenant: 'validation-customer-1',
    browser: { runner: 'npm run e2e', listSelectors: 'npm run e2e -- --list' },
  },
};

const CHECK: ValidationCheckInput = {
  id: 'confirmation-reads',
  seq: 1,
  title: 'The confirmation screen reads legibly',
  do: 'Place an order and stop at the confirmation',
  expect: 'A person can read it',
  proof: null,
  uses: [],
  covers: [],
  fleetCandidate: false,
  candidateWhy: null,
  steps: [
    {
      kind: 'screenshot',
      do: 'Capture the confirmation screen',
      area: null,
      expects: null,
      when: 'inline',
      script: null,
      scriptSweptAt: null,
      actor: 'fleet',
      why: null,
    },
  ],
};

const SUITE: ValidationCheckInput = {
  ...CHECK,
  id: 'checkout-suite',
  seq: 2,
  title: 'The checkout suite still passes',
  steps: [{ ...CHECK.steps![0]!, kind: 'suite', do: 'Run the checkout area', area: 'Checkout Tests' }],
};

function build(errors: ErrorLogEntry[]): System {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-bundle-'));
  return buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      localRunRoot: join(dir, 'local-run'),
      validationRoot: join(dir, 'validation'),
      heartbeatIntervalMs: 999_999,
      localRun: { instruction: 'npm run dev', url: 'http://localhost:5173' } as never,
      environments: [ACCEPTANCE],
    }),
    {
      worktrees: new FakeWorktreeManager(),
      stateReader: new FakeStateReader({}),
      tenants: new FakeTenantKeeper(),
      environmentProber: new FakeEnvironmentProber({ acceptance: [DEPLOYED] }),
      environmentObserver: new FakeEnvironmentObserver(),
      gitObserver: new FakeGitObserver().setContains(DEPLOYED, LANDED, true),
      projectConfigFile: join(dir, 'absent.json'),
      browserBundle: () => REASON,
      errorMirror: (entry) => errors.push(entry),
    },
  );
}

function agentTasks(system: System): string[] {
  return system.store.tasks.listTasks().map((task) => task.originRef ?? '');
}

test('an unresolvable bundle settles a local validation blocked, naming npm ci, and dispatches no agent', async () => {
  const errors: ErrorLogEntry[] = [];
  const system = build(errors);
  try {
    const started = system.store.localRuns.beginLocalRun({
      originRef: GOAL,
      ref: 'issue/12',
      dir: '/tmp/local-run',
      commit: COMMIT,
      url: 'http://localhost:5173',
    });
    system.store.localRuns.setLocalRunStatus(started.id, 'running');
    const run = system.store.localRuns.liveLocalRun();
    assert.ok(run);

    const row = system.localValidations.request({ originRef: GOAL, run });
    assert.equal(row.status, 'blocked');
    assert.equal(row.note, MESSAGE);
    assert.match(row.note ?? '', /npm ci/);
    assert.ok(
      errors.some((e) => e.message.includes(MESSAGE)),
      'recorded on the dispatch, not only at boot',
    );

    await system.harness.runCycle('manual');
    assert.deepEqual(
      agentTasks(system).filter((o) => o.includes(':validate-local:')),
      [],
      'no agent spent on a browser that cannot start',
    );
  } finally {
    await system.harness.idle();
    system.store.close();
  }
});

async function pressSheet(system: System, checks: ValidationCheckInput[]) {
  const { store } = system;
  store.validation.ingestValidation(GOAL, { checks, resources: [], supersededReason: '', amendNote: '' });
  store.verdicts.recordDelivery({ originRef: GOAL, summary: 'PR #40 landed it', by: 'assessor' });
  store.environments.recordGoalLanding({ prNumber: 40, goalRef: GOAL, sha: LANDED, mergedAt: null });
  store.remoteValidation.openRemoteSheet({ goalRef: GOAL, environment: 'acceptance' });
  store.remoteValidation.saveRemoteSheetRows(
    GOAL,
    'acceptance',
    system.remoteValidation.fold(ACCEPTANCE, GOAL).map(({ run: _run, ...row }) => ({ ...row, selected: true })),
  );
  return system.remoteRuns.press(GOAL, 'acceptance');
}

const rowOf = (system: System, id: string) =>
  system.store.remoteValidation.listRemoteSheetRows().find((r) => r.rowId === `check:${id}`);

test('an unresolvable bundle settles a sheet run’s browser rows blocked, naming npm ci, and dispatches no agent', async () => {
  const errors: ErrorLogEntry[] = [];
  const system = build(errors);
  try {
    const pressed = await pressSheet(system, [CHECK]);
    assert.equal(pressed.ok, true);
    assert.equal(pressed.ok && pressed.owed, 0, 'nothing is left owed to an agent');
    assert.equal(rowOf(system, CHECK.id)?.blockedReason, MESSAGE);
    assert.equal(system.store.remoteValidation.listRemoteRuns()[0]?.status, 'ended');
    assert.ok(errors.some((e) => e.message.includes(MESSAGE)));

    await system.harness.runCycle('manual');
    assert.deepEqual(
      agentTasks(system).filter((o) => o.includes(':validate-remote:')),
      [],
      'no agent spent on a browser that cannot start',
    );
  } finally {
    await system.harness.idle();
    system.store.close();
  }
});

test('a suite row runs on the project’s own runner, so it is still owed, and the brief says why there is no browser', async () => {
  const system = build([]);
  try {
    const pressed = await pressSheet(system, [CHECK, SUITE]);
    assert.equal(pressed.ok && pressed.owed, 1, 'the suite row is still the agent’s');
    assert.equal(rowOf(system, CHECK.id)?.blockedReason, MESSAGE, 'the screen needed the browser');
    assert.equal(rowOf(system, SUITE.id)?.blockedReason, null, 'the runner brings its own');

    const brief = configuredRemoteRunBriefs(system.config, system.store, () => REASON)[0];
    assert.equal(brief?.browser, null);
    assert.ok(brief?.briefing.includes(`${MESSAGE} So you cannot open a page yourself.`));
    assert.ok(!brief?.briefing.includes('configured none'));
  } finally {
    await system.harness.idle();
    system.store.close();
  }
});
