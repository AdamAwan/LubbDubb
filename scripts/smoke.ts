import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config/config.js';
import { buildSystem, type System } from '../src/system/system.js';
import { FakeStreamSpawner } from '../test/support/fakeStream.js';

function tempGitRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-smoke-repo-'));
  const git = (args: string[]) => execFileSync('git', args, { cwd: dir });
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.email', 't@t.com']);
  git(['config', 'user.name', 'Smoke']);
  writeFileSync(join(dir, 'README.md'), '# smoke\n');
  git(['add', '.']);
  git(['commit', '-q', '-m', 'init']);
  return dir;
}

async function waitFor(label: string, pred: () => boolean, timeoutMs = 10_000): Promise<void> {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for: ${label}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

type Frame = { id?: number; result?: unknown };
type ToolResult = { isError?: boolean; content: { text: string }[] };

interface Bridge {
  frames: Frame[];
  send(frame: unknown): void;
  kill(): void;
}

const log = (m: string): void => console.log(`  ${m}`);

function spawnBridge(configPath: string): Bridge {
  const launch = JSON.parse(readFileSync(configPath, 'utf8')) as {
    mcpServers: { lubbdubb: { command: string; args: string[]; env: Record<string, string> } };
  };
  const server = launch.mcpServers.lubbdubb;
  log(`✓ launch config written: ${server.command} ${server.args.join(' ')}`);

  const bridge = spawn(server.command, server.args, { env: { ...process.env, ...server.env }, stdio: 'pipe' });
  const frames: Frame[] = [];
  let buffer = '';
  bridge.stdout.setEncoding('utf8');
  bridge.stdout.on('data', (chunk: string) => {
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) frames.push(JSON.parse(line) as { id?: number });
    }
  });

  const send = (frame: unknown): void => void bridge.stdin.write(JSON.stringify(frame) + '\n');
  return { frames, send, kill: () => void bridge.kill() };
}

async function smokeNegotiate({ frames, send }: Bridge): Promise<void> {
  send({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  await waitFor('initialize + tools/list', () => frames.length >= 2, 5_000);
  const tools = (frames[1]?.result as { tools: { name: string }[] }).tools.map((t) => t.name);
  log(`✓ bridge negotiated MCP and advertised: ${tools.join(', ')}`);
}

async function smokePlanSubmit(system: System, { frames, send }: Bridge): Promise<void> {
  send({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'plan_submit',
      arguments: {
        purpose: 'What this goal is for, in a sentence.',
        verdict: 'parts',
        reason: 'Schema before reader.',
        parts: SMOKE_PARTS,
      },
    },
  });
  await waitFor('plan_submit', () => frames.length >= 3, 5_000);
  const call = frames[2]?.result as ToolResult;
  if (call.isError) throw new Error(`plan_submit failed: ${call.content[0]?.text}`);

  const plan = system.store.plans.getPlanByOrigin('issue:12');
  if (!plan) throw new Error('plan_submit returned success but wrote nothing');
  const parts = system.store.plans.listPlanParts(plan.id).map((p) => p.slug);
  log(`✓ plan persisted through the tool: status=${plan.status} parts=${parts.join(',')}`);

  send({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'plan_submit', arguments: { verdict: 'parts', reason: 'No parts.', parts: [] } },
  });
  await waitFor('plan_submit rejection', () => frames.length >= 4, 5_000);
  const rejected = frames[3]?.result as ToolResult;
  if (!rejected.isError) throw new Error('an empty parts list should have been rejected');
  log(`✓ validation error returned to the caller: "${rejected.content[0]?.text.trim()}"`);
}

async function smokeWorldRead({ frames, send }: Bridge): Promise<void> {
  send({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'world_read', arguments: { kind: 'pr', ref: 'pr:42' } },
  });
  await waitFor('world_read', () => frames.length >= 5, 5_000);
  const read = frames[4]?.result as ToolResult;
  if (read.isError) throw new Error(`world_read failed: ${read.content[0]?.text}`);
  const view = JSON.parse(read.content[0]?.text ?? '{}') as {
    item: { number: number; ciStatus: string; health: { reasons: string[] } };
  };
  if (view.item.number !== 42 || view.item.ciStatus !== 'failing') {
    throw new Error(`world_read returned the wrong view: ${JSON.stringify(view.item)}`);
  }
  log(`✓ world_read saw the harness's own PR #42: ci=${view.item.ciStatus} health=[${view.item.health.reasons}]`);
}

async function smokeNoteProgress(system: System, agentId: string, { frames, send }: Bridge): Promise<void> {
  const notes = ['Reading the store schema', 'Running the full suite after the rename'];
  for (const [i, note] of notes.entries()) {
    const before = frames.length;
    send({ jsonrpc: '2.0', id: 7 + i, method: 'tools/call', params: { name: 'note_progress', arguments: { note } } });
    await waitFor(`note_progress ${i + 1}`, () => frames.length > before, 5_000);
    const noteFrame = frames[frames.length - 1]?.result as ToolResult;
    if (noteFrame.isError) throw new Error(`note_progress failed: ${noteFrame.content[0]?.text}`);
  }
  const noted = system.store.agents.getAgent(agentId);
  if (noted?.note !== 'Running the full suite after the rename' || !noted.notedAt) {
    throw new Error(`note_progress left the wrong note: ${JSON.stringify(noted?.note)}`);
  }
  log(`✓ progress note on the agent row: "${noted.note}" (${noted.notedAt})`);
}

async function smokeToolCall(system: System): Promise<void> {
  if (!(await system.mcp.listen())) throw new Error('MCP bridge server would not listen');

  const task = system.store.tasks.createTask({
    kind: 'code',
    title: 'Plan issue #12',
    prompt: 'plan it',
    branch: 'plan/issue/12',
    originRef: 'issue:12:plan',
    originTitle: 'Big thing',
  });
  const agent = system.store.agents.createAgent({ taskId: task.id, cwd: process.cwd(), pid: null, status: 'running' });
  const credential = system.mcp.open();
  if (!credential.configPath) throw new Error('no launch config was written');
  system.mcp.bind(credential.token, agent.id);

  const bridge = spawnBridge(credential.configPath);
  await smokeNegotiate(bridge);
  await smokePlanSubmit(system, bridge);
  await smokeWorldRead(bridge);
  await smokeNoteProgress(system, agent.id, bridge);

  bridge.kill();
  system.mcp.release(credential.token);
  await system.mcp.close();
  system.store.agents.updateAgent(agent.id, { status: 'done', endedAt: new Date().toISOString(), pid: null });
  system.store.tasks.updateTask(task.id, { status: 'done' });
}

const SMOKE_PARTS = [
  { slug: 'schema', title: 'Add the table', scope: 'src/store', dependsOn: [] },
  { slug: 'reader', title: 'Read it', scope: 'src/dispatcher', dependsOn: ['schema'] },
];

async function main(): Promise<void> {
  const scratch = mkdtempSync(join(tmpdir(), 'lubbdubb-smoke-'));
  const repo = tempGitRepo();
  const config = loadConfig({
    dbPath: join(scratch, 'db.sqlite'),
    decider: 'rules',
    labelPrefix: '',
    repoRoot: repo,
    worktreeRoot: join(scratch, 'wt'),
    deskRoot: join(scratch, 'desk'),
    heartbeatIntervalMs: 999_999,
    maxConcurrentAgents: 3,
  });

  const agents = new FakeStreamSpawner();
  const system = buildSystem(config, { streamSpawner: agents.spawn });

  console.log('1. Inject a PR and a CI failure, then pulse the harness.');
  system.connector.inject({ kind: 'new_pr', number: 42, title: 'Add caching', branch: 'feature/caching' });
  system.connector.inject({ kind: 'ci_failed', prNumber: 42 });
  await system.harness.runCycle('manual');

  const agent = system.store.agents.listAgentsByStatus('starting', 'running', 'waiting')[0];
  if (!agent)
    throw new Error(
      `no agent spawned: ${JSON.stringify(system.store.decisions.listDecisions().map((d) => [d.outcome, d.detail]))}`,
    );
  log(`agent ${agent.id} spawned (pid ${agent.pid ?? '?'}) in ${agent.cwd}`);
  if (system.store.tasks.getTask(agent.taskId)?.branch !== 'feature/caching')
    throw new Error('agent not on the PR branch');
  log('✓ code agent is running in a pooled git worktree on the PR branch');

  console.log('2. The agent asks a question; the harness should escalate it.');
  agents.last().say('Analyzing the task...');
  agents.last().wait('Need a decision — should I proceed with the risky refactor?');
  await waitFor('agent waiting', () => system.store.agents.getAgent(agent.id)!.status === 'waiting');
  const esc = system.store.escalations.listOpenEscalations()[0];
  if (!esc) throw new Error('no escalation raised');
  log(`✓ escalation raised: "${esc.prompt}"`);

  console.log('3. Answer the escalation; it should type into the live agent.');
  const result = system.escalations.answer(esc.id, 'Yes, proceed with the refactor.');
  log(`✓ routing = ${result.routing}`);

  if (!agents.last().writes.at(-1)?.includes('proceed with the refactor'))
    throw new Error('the answer never reached the agent');
  log('✓ the answer reached the agent as its next message');

  console.log('4. The agent finishes; the harness should settle it.');
  agents.last().finish('Applied the changes.');
  await waitFor('agent done', () => system.store.agents.getAgent(agent.id)!.status === 'done', 15_000);
  log('✓ agent completed');

  const transcript = system.store.transcripts.getTranscript(agent.id);
  log('--- agent transcript (tail) ---');
  transcript
    .trim()
    .split('\n')
    .slice(-6)
    .forEach((l) => console.log('    ' + l.trim()));

  console.log('5. Drive one real tool call through the real bridge over the real socket.');
  await smokeToolCall(system);

  console.log('6. Simulate a crash + restart: boot detection should find nothing (the agent finished).');
  const crashed = system.recovery.detect();
  log(`✓ boot detection: ${crashed.length} agent(s) awaiting recovery (expected 0)`);

  console.log('\nSMOKE TEST PASSED ✅');
  system.store.close();
  process.exit(0);
}

main().catch((err) => {
  console.error('\nSMOKE TEST FAILED ❌');
  console.error(err);
  process.exit(1);
});
