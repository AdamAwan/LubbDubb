import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSystem, type System } from '../src/system/system.js';
import { loadConfig } from '../src/config/config.js';
import { FakePtyBackend } from '../src/pty/fakeBackend.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakeGitObserver } from '../src/git/fakeGitObserver.js';
import { FakeStateReader } from '../src/validation/remote/fakeStateReader.js';
import { FakeTenantKeeper } from '../src/validation/remote/fakeTenantKeeper.js';
import { FakeEnvironmentProber } from '../src/environments/fakeProber.js';
import { FakeEnvironmentObserver } from '../src/environments/fakeObserver.js';
import { remoteValidationRunDir } from '../src/validation/remote/origin.js';
import { mergeCheck } from '../src/validation/checkMerge.js';
import { foldRowOutcome, parseRunReport } from '../src/validation/remote/report.js';
import { fleetHolds, fleetWillRun, stepCapabilities } from '../src/validation/steps.js';
import { validationCheckSetInputs } from '../src/validation/checkDocument.js';
import { commentSink } from './support/commentSink.js';
import type { EnvironmentConfig } from '../src/environments/policy.js';
import type { ValidationCheckInput, ValidationStep } from '../src/types.js';

const GOAL = 'issue:12';
const DEPLOYED = 'bbbbbbb2222222222222222222222222222222bb';

const ACCEPTANCE: EnvironmentConfig = {
  name: 'acceptance',
  at: './scripts/deployed-sha.sh acceptance',
  validate: {
    permits: ['check'],
    tenant: 'validation-customer-1',
    browser: { runner: 'npm run e2e', listSelectors: 'npm run e2e -- --list' },
  },
};

function step(kind: 'browser' | 'screenshot', what: string, actor: 'fleet' | 'human' = 'fleet'): ValidationStep {
  return {
    kind,
    do: what,
    area: null,
    expects: null,
    when: 'inline',
    script: null,
    scriptSweptAt: null,
    actor,
    why: actor === 'human' ? 'nothing declares a browser' : null,
  };
}

function input(id: string, seq: number, over: Partial<ValidationCheckInput> = {}): ValidationCheckInput {
  return {
    id,
    seq,
    title: `Check ${id}`,
    do: 'Open the transactions page and read the label colours',
    expect: 'Every label clears 4.5:1',
    proof: null,
    uses: [],
    covers: [],
    fleetCandidate: true,
    candidateWhy: 'Read from computed styles and compared against fixed numbers.',
    steps: [step('browser', 'Read the contrast of each risk label'), step('screenshot', 'Capture the page')],
    ...over,
  };
}

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

interface Bench {
  system: System;
  dir: string;
  runId: string;
}

function bench(checks: ValidationCheckInput[]): Bench {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-measurable-'));
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      labelPrefix: '',
      dbPath: ':memory:',
      agentMode: 'raw',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      heartbeatIntervalMs: 999_999,
      environments: [ACCEPTANCE],
    }),
    {
      worktrees: new FakeWorktreeManager(),
      backend: new FakePtyBackend(),
      sink: commentSink({}),
      stateReader: new FakeStateReader({}),
      tenants: new FakeTenantKeeper(),
      environmentProber: new FakeEnvironmentProber({ acceptance: [DEPLOYED] }),
      environmentObserver: new FakeEnvironmentObserver(),
      gitObserver: new FakeGitObserver(),
      projectConfigFile: join(dir, 'absent.json'),
      errorMirror: () => {},
    },
  );
  const { store, config } = system;
  store.validation.ingestValidation(GOAL, { checks, resources: [], supersededReason: '', amendNote: '' });
  store.remoteValidation.openRemoteSheet({ goalRef: GOAL, environment: 'acceptance' });
  store.remoteValidation.saveRemoteSheetRows(
    GOAL,
    'acceptance',
    checks.map((check) => ({
      rowId: `check:${check.id}`,
      kind: 'check' as const,
      seq: check.seq,
      title: check.title,
      sourceId: check.id,
      selected: true,
      blockedReason: null,
      awaitingApproval: false,
      matched: null,
      idleReason: null,
    })),
  );
  const { run } = store.remoteValidation.beginRemoteRun({
    goalRef: GOAL,
    environment: 'acceptance',
    tenant: 'validation-customer-1',
    startedSha: DEPLOYED,
  });
  assert.ok(run !== null);
  const artefacts = join(remoteValidationRunDir(config.validationRoot, GOAL, run.id), 'artefacts');
  mkdirSync(artefacts, { recursive: true });
  for (const check of checks) writeFileSync(join(artefacts, `${check.id}.png`), PIXEL);
  return { system, dir, runId: run.id };
}

async function settle(b: Bench, rows: unknown[]): Promise<void> {
  const reportPath = join(b.dir, 'report.json');
  writeFileSync(reportPath, JSON.stringify(rows));
  const settled = await b.system.remoteReadings.settle(b.runId, { reportPath, artefacts: null });
  assert.ok(settled.ok, 'ok' in settled ? '' : String(settled));
}

function close(b: Bench): void {
  b.system.store.close();
  rmSync(b.dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
}

function reading(b: Bench, id: string) {
  return b.system.store.remoteValidation.listRemoteReadings().find((r) => r.rowId === `check:${id}`);
}

function checkOf(b: Bench, id: string) {
  return b.system.store.validation.listValidationChecks(GOAL).find((c) => c.id === id);
}

test('an assertion whose data the tenant lacks is blocked, names the gap, and keeps the screen', async () => {
  const b = bench([input('label-contrast', 1), input('chip-contrast', 2)]);
  await settle(b, [
    { selector: 'label-contrast', status: 'skipped', capture: 'label-contrast.png', note: 'page captured' },
    {
      selector: 'label-contrast',
      status: 'blocked',
      capture: 'label-contrast.png',
      note: 'the tenant holds no Low, Medium or Critical risk to measure',
    },
    { selector: 'chip-contrast', status: 'skipped', capture: 'chip-contrast.png' },
    { selector: 'chip-contrast', status: 'passed', capture: 'chip-contrast.png' },
  ]);

  const blocked = reading(b, 'label-contrast');
  assert.equal(blocked?.outcome, 'blocked', 'never captured: the check asserts, so the assertion decides');
  assert.match(blocked?.detail ?? '', /no Low, Medium or Critical risk/, 'the missing data is named');
  assert.match(blocked?.capture ?? '', /^capture-/, 'the screen rides along as evidence');
  assert.equal(checkOf(b, 'label-contrast')?.state, 'unrun', 'a blocked row writes nothing on the check');
  assert.equal(
    checkOf(b, 'label-contrast')?.actor,
    'human',
    'a fleet check the run could not decide is a person’s again',
  );
  assert.match(checkOf(b, 'label-contrast')?.handbackNote ?? '', /no Low, Medium or Critical risk/);

  const passed = checkOf(b, 'chip-contrast');
  assert.equal(passed?.state, 'passed', 'a screen beside a passing assertion does not demote it');
  assert.equal(passed?.resultBy, 'agent');
  assert.match(passed?.capture ?? '', /^capture-/);
  close(b);
});

test('a failed assertion with a screen is a failure, carrying the screen', async () => {
  const b = bench([input('label-contrast', 1)]);
  await settle(b, [
    { selector: 'label-contrast', status: 'failed', capture: 'label-contrast.png', note: 'High reads 3.9:1' },
  ]);
  const check = checkOf(b, 'label-contrast');
  assert.equal(check?.state, 'failed');
  assert.match(check?.capture ?? '', /^capture-/);
  close(b);
});

test('a check that only hands a screen back is still captured for a person to judge', async () => {
  const b = bench([input('looks-right', 1, { fleetCandidate: false, steps: [step('screenshot', 'Capture it')] })]);
  await settle(b, [{ selector: 'looks-right', status: 'skipped', capture: 'looks-right.png' }]);
  assert.equal(checkOf(b, 'looks-right')?.state, 'captured');
  close(b);
});

// ------------------------------------------------------------ who a freshly written check belongs to

function merged(over: Partial<ValidationCheckInput>) {
  return mergeCheck({
    originRef: GOAL,
    prev: undefined,
    input: input('label-contrast', 1, over),
    letter: 'A',
    ts: '2026-01-01T00:00:00.000Z',
    amendNote: null,
  });
}

test('a nominated check whose every step is the fleet’s is written as the fleet’s', () => {
  assert.equal(merged({}).actor, 'fleet');
  assert.equal(merged({ fleetCandidate: false }).actor, 'human', 'no nomination, no hand-over');
  assert.equal(
    merged({ steps: [step('browser', 'Read it'), step('browser', 'Judge the colours', 'human')] }).actor,
    'human',
    'a step a person must take keeps the check a person’s',
  );
  assert.equal(merged({ steps: [] }).actor, 'human', 'prose alone is still the operator’s press to settle');
});

test('an amendment keeps whoever holds the check, and rewording re-derives it', () => {
  const first = merged({ fleetCandidate: false });
  const kept = mergeCheck({
    originRef: GOAL,
    prev: first,
    input: input('label-contrast', 1),
    letter: 'A',
    ts: '2026-01-02T00:00:00.000Z',
    amendNote: null,
  });
  assert.equal(kept.actor, 'human', 'the same wording keeps its holder');
  const reworded = mergeCheck({
    originRef: GOAL,
    prev: first,
    input: input('label-contrast', 1, { expect: 'Every label clears 7:1' }),
    letter: 'A',
    ts: '2026-01-02T00:00:00.000Z',
    amendNote: null,
  });
  assert.equal(reworded.actor, 'fleet');
});

test('a fleet check the sheet carries is owed to no person and sent to no browserless agent', () => {
  const check = merged({});
  assert.equal(fleetHolds(check), true);
  assert.equal(fleetWillRun(check), false);
});

test('the planner’s own path lands a nominated browser-and-screenshot check on the fleet', () => {
  const declared = {
    id: 'label-contrast',
    title: 'Risk labels clear 4.5:1',
    do: 'Open the transactions page and read the label colours',
    expect: 'Every label clears 4.5:1',
    uses: [],
    covers: [],
    fleetCandidate: true,
    why: 'Read from computed styles and compared against fixed numbers.',
    steps: [
      { kind: 'browser' as const, do: 'Read the contrast of each risk label' },
      { kind: 'screenshot' as const, do: 'Capture the page' },
    ],
  };
  const [resolved] = validationCheckSetInputs([declared], [], [], stepCapabilities([ACCEPTANCE]));
  assert.ok(resolved !== undefined);
  assert.deepEqual(
    (resolved.steps ?? []).map((s) => s.actor),
    ['fleet', 'fleet'],
    'a screenshot is the fleet’s wherever a browser is declared',
  );
  const check = mergeCheck({
    originRef: GOAL,
    prev: undefined,
    input: resolved,
    letter: 'A',
    ts: '2026-01-01T00:00:00.000Z',
    amendNote: null,
  });
  assert.equal(check.actor, 'fleet');

  const [bare] = validationCheckSetInputs([declared], [], [], stepCapabilities([{ ...ACCEPTANCE, validate: {} }]));
  assert.ok(bare !== undefined);
  assert.equal(
    mergeCheck({
      originRef: GOAL,
      prev: undefined,
      input: bare,
      letter: 'A',
      ts: '2026-01-01T00:00:00.000Z',
      amendNote: null,
    }).actor,
    'human',
    'with no browser declared the nomination alone assigns nobody',
  );
});

test('one assertion taken and one it could not take is blocked, never a pass', () => {
  for (const instrument of ['agent', 'script'] as const) {
    const report = parseRunReport(
      JSON.stringify([
        { selector: 'label-contrast', status: 'passed' },
        { selector: 'label-contrast', status: 'blocked', note: 'the tenant holds no Critical risk' },
      ]),
    );
    const row = foldRowOutcome({
      environment: 'acceptance',
      area: 'label-contrast',
      matched: null,
      instrument,
      report,
    });
    assert.equal(row.outcome, 'blocked', instrument);
    assert.equal(row.executed, 1, 'a blocked assertion was never executed');
    assert.match(row.detail ?? '', /no Critical risk/);
  }
});
