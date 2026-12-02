import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Config } from '../src/config/config.js';
import { loadConfig } from './support/config.js';
import { buildSystem, type System } from '../src/system/system.js';
import { parseActions } from '../src/dispatcher/actions.js';
import { retryResumeFor } from '../src/executor/retryResume.js';
import type { Spawner, StreamChild } from '../src/agents/streamJsonSession.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { FakePtyBackend } from '../src/pty/fakeBackend.js';

class FakeChild extends EventEmitter implements StreamChild {
  pid = 555;
  private out = new EventEmitter();
  stdout = { on: (ev: string, cb: (d: string) => void) => this.out.on(ev, cb) } as unknown as NodeJS.ReadableStream;
  stderr = null;
  stdin = { write: () => {}, end: () => {} } as unknown as NodeJS.WritableStream;
  override on(event: 'exit', cb: (code: number | null) => void): this {
    return super.on(event, cb);
  }
  kill(): void {}
}

interface Launch {
  args: string[];
  cwd: string;
}

function recordingSpawner(): { spawner: Spawner; launches: Launch[] } {
  const launches: Launch[] = [];
  const spawner: Spawner = (_command, args, opts) => {
    launches.push({ args, cwd: opts.cwd });
    return new FakeChild();
  };
  return { spawner, launches };
}

function testConfig(mode: 'stream' | 'raw', extra: Partial<Config> = {}): Config {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-retry-resume-'));
  return loadConfig({
    selfUpdate: { enabled: false } as never,
    ...extra,
    labelPrefix: '',
    dbPath: ':memory:',
    agentMode: mode,
    deskRoot: join(dir, 'desk'),
    worktreeRoot: join(dir, 'wt'),
    heartbeatIntervalMs: 999_999,
    maxConcurrentAgents: 3,
  });
}

async function dispatch(
  system: System,
  origin: string,
  opts: { kind?: 'code' | 'desk'; branch?: string; prompt?: string } = {},
): Promise<void> {
  const kind = opts.kind ?? 'code';
  const raw =
    kind === 'code'
      ? {
          type: 'dispatch_code_agent',
          branch: opts.branch ?? 'issue/901',
          title: 'Resolve issue #901',
          prompt: opts.prompt ?? 'Resolve issue #901.',
          originRef: origin,
          rule: 'issue-pickup',
          reason: 'Open issue #901 has no open PR.',
        }
      : {
          type: 'dispatch_desk_agent',
          title: 'Look into #901',
          prompt: opts.prompt ?? 'Look into it.',
          originRef: origin,
          rule: 'manual-job',
          reason: 'The operator asked.',
        };
  const parsed = parseActions([raw]);
  assert.equal(parsed.rejected.length, 0, 'the test action is valid');
  await system.executor.execute(`cycle_${origin}_${system.store.tasks.listTasks().length}`, {
    ...parsed,
    rationale: '',
  });
}

function finishLiveAgent(system: System): void {
  const live = system.store.agents.listAgentsByStatus('starting', 'running')[0];
  assert.ok(live, 'there is a live agent to finish');
  assert.equal(system.agents.complete(live.id), true);
  assert.equal(system.store.agents.getAgent(live.id)!.status, 'done');
}

function sessionFlag(launch: Launch): { flag: string; id: string } {
  const i = launch.args.findIndex((a) => a === '--session-id' || a === '--resume');
  assert.notEqual(i, -1, 'the launch pins or resumes a session');
  return { flag: launch.args[i]!, id: launch.args[i + 1]! };
}

test('a re-dispatched origin resumes the previous agent’s conversation instead of starting cold', async () => {
  const { spawner, launches } = recordingSpawner();
  const system = buildSystem(testConfig('stream'), {
    worktrees: new FakeWorktreeManager(),
    streamSpawner: spawner,
    errorMirror: () => {},
  });

  await dispatch(system, 'issue:901');
  finishLiveAgent(system);
  await dispatch(system, 'issue:901');

  assert.equal(launches.length, 2, 'two launches');
  const first = sessionFlag(launches[0]!);
  const second = sessionFlag(launches[1]!);

  assert.equal(first.flag, '--session-id');
  assert.equal(second.flag, '--resume');
  assert.equal(second.id, first.id, 'the second launch re-opens the first’s conversation');
  assert.equal(launches[1]!.args.includes('--session-id'), false, 'and does not also pin it');
  assert.equal(launches[1]!.cwd, launches[0]!.cwd, 'in the directory the transcript is keyed to');

  const agents = system.store.agents.listAgents();
  assert.equal(agents.length, 2, 'a retry writes a new agent row rather than reusing one');
  assert.notEqual(agents[0]!.taskId, agents[1]!.taskId, 'each attempt owns its task row');
  assert.equal(agents[0]!.sessionId, agents[1]!.sessionId, 'both rows name the one conversation');
  for (const agent of agents) {
    assert.equal(system.store.tasks.getTask(agent.taskId)!.originRef, 'issue:901', 'both attempts on the same origin');
  }

  const retryTask = system.store.tasks.getTask(agents[0]!.taskId)!;
  assert.match(retryTask.prompt, /this is attempt 2/i);
  assert.match(retryTask.prompt, /without the concern being cleared/i);
  assert.match(retryTask.prompt, /worktree was removed/i, 'a code retry is warned its worktree was recreated');
  assert.match(retryTask.prompt, /Resolve issue #901\./, 'and still restates the concern as it stands now');
  assert.equal(
    retryTask.prompt.indexOf('attempt 2') < retryTask.prompt.indexOf('Resolve issue #901.'),
    true,
    'the retry note comes before the restated concern, not after it',
  );
  assert.doesNotMatch(retryTask.prompt, /resumed after a server restart/i, 'not the restart wording');

  const executed = system.store.decisions.listDecisions().filter((d) => d.outcome === 'executed');
  assert.match(executed[0]!.detail, /Resumed the previous agent's conversation/);

  system.store.close();
});

test('a first dispatch of an origin starts cold, and says so', async () => {
  const { spawner, launches } = recordingSpawner();
  const system = buildSystem(testConfig('stream'), {
    worktrees: new FakeWorktreeManager(),
    streamSpawner: spawner,
    errorMirror: () => {},
  });

  await dispatch(system, 'issue:902', { branch: 'issue/902' });

  assert.equal(sessionFlag(launches[0]!).flag, '--session-id');
  const task = system.store.tasks.getTask(system.store.tasks.listTasks()[0]!.id)!;
  assert.doesNotMatch(task.prompt, /this is attempt/i, 'nothing to inherit, so no retry note');
  assert.match(
    system.store.decisions.listDecisions().find((d) => d.outcome === 'executed')!.detail,
    /^Spawned code agent/,
  );

  system.store.close();
});

test('a conversation is inherited at most once — the attempt after a resume is cold again', async () => {
  const { spawner, launches } = recordingSpawner();
  const system = buildSystem(testConfig('stream'), {
    worktrees: new FakeWorktreeManager(),
    streamSpawner: spawner,
    errorMirror: () => {},
  });

  await dispatch(system, 'issue:901');
  finishLiveAgent(system);
  await dispatch(system, 'issue:901');
  finishLiveAgent(system);
  await dispatch(system, 'issue:901');

  assert.equal(launches.length, 3);
  assert.equal(sessionFlag(launches[1]!).flag, '--resume');
  const third = sessionFlag(launches[2]!);
  assert.equal(third.flag, '--session-id');
  assert.notEqual(third.id, sessionFlag(launches[0]!).id, 'a fresh conversation, not the twice-failed one');

  system.store.close();
});

test('a live agent on the origin is never resumed — the dispatch is skipped as in-flight', async () => {
  const { spawner, launches } = recordingSpawner();
  const system = buildSystem(testConfig('stream'), {
    worktrees: new FakeWorktreeManager(),
    streamSpawner: spawner,
    errorMirror: () => {},
  });

  await dispatch(system, 'issue:901');
  await dispatch(system, 'issue:901');

  assert.equal(launches.length, 1, 'no second process on one conversation');
  const skipped = system.store.decisions.listDecisions().find((d) => d.outcome === 'skipped');
  assert.ok(skipped, 'the origin gate refused it');
  assert.match(skipped.detail, /already in flight/);

  assert.equal(retryResumeFor('issue:901', system.store), null);

  system.store.close();
});

test('a non-resumable runtime re-dispatches cold, and the audit does not claim otherwise', async () => {
  const system = buildSystem(testConfig('raw'), {
    worktrees: new FakeWorktreeManager(),
    backend: new FakePtyBackend(),
    errorMirror: () => {},
  });

  await dispatch(system, 'issue:901');
  finishLiveAgent(system);
  await dispatch(system, 'issue:901');

  const agents = system.store.agents.listAgents();
  assert.equal(agents.length, 2);
  for (const agent of agents) assert.equal(agent.sessionId, null, 'raw pins nothing to resume');
  const spawns = system.store.decisions
    .listDecisions()
    .filter((d) => d.outcome === 'executed' && d.action.type === 'dispatch_code_agent');
  assert.equal(spawns.length, 2, 'both dispatches are audited');
  for (const spawn of spawns)
    assert.match(spawn.detail, /^Spawned code agent/, 'the audit reports the cold spawn that actually happened');

  system.store.close();
});

test('a desk retry re-attaches in the previous scratch directory, not a fresh one', async () => {
  const { spawner, launches } = recordingSpawner();
  const system = buildSystem(testConfig('stream'), {
    worktrees: new FakeWorktreeManager(),
    streamSpawner: spawner,
    errorMirror: () => {},
  });

  await dispatch(system, 'issue:903', { kind: 'desk' });
  finishLiveAgent(system);
  await dispatch(system, 'issue:903', { kind: 'desk' });

  assert.equal(launches[1]!.cwd, launches[0]!.cwd, 'the retry lands where its transcript is');
  assert.equal(sessionFlag(launches[1]!).flag, '--resume');
  const retryTask = system.store.tasks.getTask(system.store.agents.listAgents()[0]!.taskId)!;
  assert.doesNotMatch(retryTask.prompt, /worktree was removed/i, 'a desk agent keeps its scratch dir');

  system.store.close();
});

test('a killed agent’s conversation is not inherited', async () => {
  const { spawner, launches } = recordingSpawner();
  const system = buildSystem(testConfig('stream'), {
    worktrees: new FakeWorktreeManager(),
    streamSpawner: spawner,
    errorMirror: () => {},
  });

  await dispatch(system, 'issue:901');
  const live = system.store.agents.listAgentsByStatus('starting', 'running')[0]!;
  system.agents.kill(live.id);
  assert.equal(retryResumeFor('issue:901', system.store), null, 'a decided ending is not resumed');

  await dispatch(system, 'issue:901');
  assert.equal(sessionFlag(launches[1]!).flag, '--session-id', 'so the next attempt is cold');

  system.store.close();
});
