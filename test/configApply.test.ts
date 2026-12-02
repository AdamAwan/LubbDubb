import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type Config } from '../src/config/config.js';
import { loadConfig } from './support/config.js';
import { LiveConfig } from '../src/config/configApply.js';
import { RuntimeControl } from '../src/runtimeControl.js';
import type { CiPolicy } from '../src/ci/ciPolicy.js';

function recordingDispatcher(): { seen: CiPolicy[]; setCiPolicy: (ci: CiPolicy) => void } {
  const seen: CiPolicy[] = [];
  return { seen, setCiPolicy: (ci: CiPolicy) => seen.push(ci) };
}

function harness(overrides: Partial<Config> = {}, checkBrowser: (browser: unknown) => void = () => {}) {
  const running = loadConfig({ maxConcurrentAgents: 3, ...overrides });
  const runtimeControl = new RuntimeControl(running.maxConcurrentAgents, running.startPaused);
  const dispatcher = recordingDispatcher();
  const live = new LiveConfig({ running, runtimeControl, dispatcher, checkBrowser });
  return { running, runtimeControl, dispatcher, live };
}

test('a live browser change is checked as boot checks it', () => {
  const checked: unknown[] = [];
  const { live } = harness({}, (browser) => checked.push(browser));
  const browser = { key: 'browser', command: '{node}', args: ['{playwrightMcp}'] };
  live.apply(
    loadConfig({ maxConcurrentAgents: 3, localValidation: { auto: false, instruction: '', setup: '', browser } }),
  );
  assert.deepEqual(checked, [browser]);
});

test('the agent cap applies now: the configured value and the live one both move', () => {
  const { running, runtimeControl, live } = harness();

  const changes = live.apply(loadConfig({ maxConcurrentAgents: 6 }));

  assert.deepEqual(
    changes.map((change) => ({ path: change.path, applied: change.applied })),
    [{ path: 'maxConcurrentAgents', applied: true }],
  );
  assert.equal(runtimeControl.cap, 6, 'the live cap was re-seated, not just the file');
  assert.equal(running.maxConcurrentAgents, 6, 'and the object every late reader holds');
  assert.deepEqual(live.pending(), [], 'nothing is waiting for a restart');
});

test('the CI policy applies now by re-seating the dispatcher, not by assignment alone', () => {
  const { running, dispatcher, live } = harness();
  const checks = [{ match: 'build', onFailure: 'dispatch' as const }];

  live.apply(loadConfig({ maxConcurrentAgents: 3, ci: { checks } }));

  assert.deepEqual(
    dispatcher.seen,
    [{ checks }],
    'the dispatcher took a copy at construction and had to be handed one',
  );
  assert.deepEqual(running.ci.checks, checks);
});

test('the state colours apply now, because the snapshot reads the running config each poll', () => {
  const { running, live } = harness();
  const colours = { Worthyable: '#7fb3ff' };

  live.apply(loadConfig({ maxConcurrentAgents: 3, issueStateColours: colours }));

  assert.deepEqual(running.issueStateColours, colours, 'the object the snapshot builder reads by reference');
  assert.deepEqual(live.pending(), [], 'no restart is owed for a colour');
});

test('a key with no arm lands in the file and is reported as pending, not applied', () => {
  const { running, live } = harness();

  const changes = live.apply(loadConfig({ maxConcurrentAgents: 3, agentPermissionMode: 'acceptEdits' }));

  assert.deepEqual(changes, [{ path: 'agentPermissionMode', from: 'auto', to: 'acceptEdits', applied: false }]);
  assert.deepEqual(
    live.pending().map((change) => change.path),
    ['agentPermissionMode'],
  );
  assert.equal(running.agentPermissionMode, 'auto', 'the running harness keeps the posture it booted with');
});

test('editing a pending key twice leaves one row, saying where it started and where it is now', () => {
  const { live } = harness();
  const base = { maxConcurrentAgents: 3 };

  live.apply(loadConfig({ ...base, claudeCommand: 'claude-beta' }));
  live.apply(loadConfig({ ...base, claudeCommand: 'claude-canary' }));

  assert.deepEqual(live.pending(), [{ path: 'claudeCommand', from: 'claude', to: 'claude-canary', applied: false }]);
});

test('putting a pending key back to what the harness is running clears it', () => {
  const { live } = harness();
  const base = { maxConcurrentAgents: 3 };

  live.apply(loadConfig({ ...base, agentPermissionMode: 'acceptEdits' }));
  live.apply(loadConfig({ ...base }));

  assert.deepEqual(live.pending(), [], 'nothing is waiting for a restart any more');
});

test('one apply reports live and restart-only changes together, each saying which it is', () => {
  const { live } = harness();

  const changes = live.apply(loadConfig({ maxConcurrentAgents: 8, agentPermissionMode: 'acceptEdits' }));

  assert.deepEqual(changes.map((change) => `${change.path}:${change.applied ? 'now' : 'restart'}`).sort(), [
    'agentPermissionMode:restart',
    'maxConcurrentAgents:now',
  ]);
});

test('an unchanged config is not a change', () => {
  const { live } = harness();
  assert.deepEqual(live.apply(loadConfig({ maxConcurrentAgents: 3 })), []);
});

test('feature summaries apply now, so the Features banner can turn them on without a restart', () => {
  const { running, live } = harness({ featureBoard: false });

  const changes = live.apply(loadConfig({ maxConcurrentAgents: 3, featureBoard: true }));

  assert.deepEqual(
    changes.map((change) => ({ path: change.path, applied: change.applied })),
    [{ path: 'featureBoard', applied: true }],
  );
  assert.equal(running.featureBoard, true, 'the object featureSummariesOn reads on every pulse');
  assert.deepEqual(live.pending(), [], 'no restart is owed for it');
});
