import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.js';
import type { TurnOutcome } from '../src/agents/headlessTurn.js';
import { discussionSection } from '../src/discussions/promptSection.js';
import type { InboxBrain } from '../src/inbox/runner.js';
import { ClaudeTeamsScanner, parseScan, TeamsScanDesk, teamsSettings, type TeamsScanner } from '../src/inbox/teams.js';
import type { InboxTeamsConfig } from '../src/inbox/policy.js';
import type { Issue, TeamsScanStatus } from '../src/types.js';
import type { InboxPayload } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';
import { FakeStreamSpawner, type FakeStreamChild } from './support/fakeStream.js';
import { buildSystem, type System } from './support/system.js';

// → docs/spec/inbox.md#teams, docs/spec/inbox.md#private-until-shared

const NOW = '2026-12-03T09:00:00.000Z';

const ISSUES: Issue[] = [
  { id: 'i412', number: 412, title: 'Checkout revamp', body: '', labels: [], state: 'open', linkedPrNumber: null },
];

class ScriptedScanner implements TeamsScanner {
  readonly asked: string[] = [];
  constructor(private readonly answers: Array<() => TurnOutcome>) {}
  scan(input: { message: string }): Promise<TurnOutcome> {
    this.asked.push(input.message);
    return Promise.resolve(this.answers.shift()!());
  }
}

const SORTED = JSON.stringify({
  items: [{ kind: 'decision', title: 'No new payment providers', quote: 'finance says no', home: 412, why: 'x' }],
});

const brain: InboxBrain = {
  sort: () => Promise.resolve({ kind: 'ok', usage: null, text: SORTED }),
  judge: () => Promise.resolve({ kind: 'ok', usage: null, text: '{"related":[]}' }),
};

const TEAMS: InboxTeamsConfig = {
  mcpConfig: 'teams-mcp.json',
  readTools: ['mcp__teams__list_messages'],
  chats: ['Checkout squad'],
};

function desk(system: System): TeamsScanDesk {
  assert.ok(system.teams instanceof TeamsScanDesk);
  return system.teams;
}

function build(scanner: TeamsScanner | undefined, teams: InboxTeamsConfig | undefined = TEAMS): System {
  const root = mkdtempSync(join(tmpdir(), 'lubbdubb-teams-'));
  const repoRoot = join(root, 'widgets');
  mkdirSync(repoRoot);
  const system = buildSystem(
    loadConfig({
      selfUpdate: { enabled: false } as never,
      auth: { enabled: false } as never,
      dbPath: ':memory:',
      repoRoot,
      deskRoot: join(root, 'desk'),
      worktreeRoot: join(root, 'wt'),
      heartbeatIntervalMs: 999_999,
      discussionsDir: join(root, 'notes'),
      ...(teams === undefined ? {} : { inboxTeams: teams }),
    }),
    {
      worktrees: new FakeWorktreeManager(),
      errorMirror: () => {},
      inboxBrain: brain,
      ...(scanner === undefined ? {} : { teamsScanner: scanner }),
    },
  );
  system.store.world.setWorldBaseline({ takenAt: NOW, pullRequests: [], issues: ISSUES });
  return system;
}

const ONE_DROP = (): TurnOutcome => ({
  kind: 'ok',
  usage: null,
  text: JSON.stringify({
    drops: [{ chat: 'Checkout squad', from: 'Priya', text: 'Priya: finance says no new providers', ids: ['m1'] }],
  }),
});

test('a Teams scan saves what it finds as drops, sorted like any other, and skips messages it already saved', async () => {
  const scanner = new ScriptedScanner([ONE_DROP, ONE_DROP]);
  const system = build(scanner);
  const { app } = await buildApp(system);
  const first = await app.inject({ method: 'POST', url: '/api/inbox/teams/scan' });
  assert.equal(first.statusCode, 200, first.body);
  await desk(system).settled();
  await system.inboxSorter!.settled();
  assert.match(scanner.asked[0]!, /Checkout squad/);

  const inbox = (await app.inject({ method: 'GET', url: '/api/inbox' })).json() as InboxPayload;
  assert.equal(inbox.drops.length, 1);
  assert.deepEqual(inbox.drops[0]!.teams, { chat: 'Checkout squad' });
  assert.equal(inbox.drops[0]!.status, 'sorted');
  const status = inbox.teams as TeamsScanStatus;
  assert.notEqual(status.lastScanAt, null);
  assert.equal(status.failure, null);

  desk(system).scanNow();
  await desk(system).settled();
  assert.equal(system.inbox.list().length, 1, 'a message already saved is not saved twice');
  assert.match(scanner.asked[1]!, new RegExp(`after ${status.lastScanAt!.replace(/\./g, '\\.')}`));
  await app.close();
  system.store.close();
});

test('a failed Teams scan keeps its reason and saves nothing', async () => {
  const system = build(new ScriptedScanner([() => ({ kind: 'failed', why: 'server down', usage: null })]));
  desk(system).scanNow();
  await desk(system).settled();
  assert.equal(desk(system).status().failure, 'server down');
  assert.equal(desk(system).status().lastScanAt, null, 'the next scan reads from the same point');
  assert.equal(system.inbox.list().length, 0);
  system.store.close();
});

test('Teams stays off without read tools, and the route says why', async () => {
  const system = build(new ScriptedScanner([]), { mcpConfig: 'x.json', readTools: [], chats: ['a'] });
  assert.ok(system.teams !== null && 'off' in system.teams);
  const { app } = await buildApp(system);
  const res = await app.inject({ method: 'POST', url: '/api/inbox/teams/scan' });
  assert.equal(res.statusCode, 409);
  assert.match(res.body, /readTools/);
  await app.close();
  system.store.close();
});

test('the Teams settings refuse a tool that is not an MCP tool', () => {
  assert.deepEqual(teamsSettings(undefined), null);
  const bad = teamsSettings({ mcpConfig: 'x', readTools: ['Bash'], chats: ['a'] });
  assert.ok(bad !== null && 'off' in bad);
  for (const wide of ['mcp__teams', 'mcp__teams__*'])
    assert.ok(
      'off' in teamsSettings({ mcpConfig: 'x', readTools: [wide], chats: ['a'] })!,
      `${wide} names a whole server`,
    );
  const good = teamsSettings({ mcpConfig: 'x', readTools: ['mcp__t__read'], chats: ['a'] });
  assert.ok(good !== null && 'ok' in good && good.ok.everyMinutes === 30);
});

const CONNECTOR_TEAMS: InboxTeamsConfig = {
  readTools: ['mcp__claude_ai_Microsoft_365__list_chat_messages'],
  chats: ['Checkout squad'],
};

async function startConnectorScan(): Promise<{ system: System; child: FakeStreamChild }> {
  const spawner = new FakeStreamSpawner();
  const settings = teamsSettings(CONNECTOR_TEAMS);
  assert.ok(settings !== null && 'ok' in settings);
  const scanner = new ClaudeTeamsScanner({
    command: 'claude',
    cwd: tmpdir(),
    systemPrompt: () => 'scan',
    settings: settings.ok,
    spawn: spawner.spawn,
    reap: () => {},
  });
  const system = build(scanner, CONNECTOR_TEAMS);
  desk(system).scanNow();
  await new Promise((r) => setImmediate(r));
  return { system, child: spawner.last() };
}

test('connector-only read tools need no MCP config and launch without the strict flag, still read-only', async () => {
  const { system, child } = await startConnectorScan();
  assert.ok(!child.args.includes('--strict-mcp-config'));
  assert.ok(!child.args.includes('--mcp-config'));
  assert.equal(child.args[child.args.indexOf('--allowedTools') + 1], CONNECTOR_TEAMS.readTools![0]);
  assert.equal(child.args[child.args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.equal(child.args[child.args.indexOf('--setting-sources') + 1], '');
  child.line({ type: 'system', subtype: 'init', tools: ['Read', ...CONNECTOR_TEAMS.readTools!] });
  const answer = ONE_DROP() as { text: string };
  child.result({ result: answer.text });
  child.exit(0);
  await desk(system).settled();
  assert.equal(desk(system).status().failure, null);
  assert.equal(system.inbox.list().length, 1);
  system.store.close();
});

test('a scan whose read tools are not all in the turn fails, names them, and keeps the read-from point', async () => {
  const { system, child } = await startConnectorScan();
  child.line({ type: 'system', subtype: 'init', tools: ['Read'] });
  child.result({ result: '{"drops":[]}' });
  child.exit(0);
  await desk(system).settled();
  assert.match(desk(system).status().failure ?? '', /mcp__claude_ai_Microsoft_365__list_chat_messages/);
  assert.equal(desk(system).status().lastScanAt, null);
  system.store.close();
});

test('a read tool that arrives after init counts once the turn calls it', async () => {
  const { system, child } = await startConnectorScan();
  child.line({ type: 'system', subtype: 'init', tools: ['Read'] });
  child.toolUse(CONNECTOR_TEAMS.readTools![0]!);
  child.result({ result: '{"drops":[]}' });
  child.exit(0);
  await desk(system).settled();
  assert.equal(desk(system).status().failure, null);
  assert.notEqual(desk(system).status().lastScanAt, null);
  system.store.close();
});

test('a turn that fails before listing its tools keeps its own reason', async () => {
  const { system, child } = await startConnectorScan();
  child.result({ subtype: 'error_during_execution', result: 'server exploded' });
  child.exit(1);
  await desk(system).settled();
  assert.match(desk(system).status().failure ?? '', /server exploded/);
  system.store.close();
});

test('only connector read tools may go without an MCP config', () => {
  const off = teamsSettings({ readTools: ['mcp__teams__read'], chats: ['a'] });
  assert.ok(off !== null && 'off' in off && /mcpConfig/.test(off.off));
  const mixed = teamsSettings({ readTools: ['mcp__teams__read', CONNECTOR_TEAMS.readTools![0]!], chats: ['a'] });
  assert.ok(mixed !== null && 'off' in mixed, 'a local tool still needs its config');
});

test('the scan answer keeps only drops with text', () => {
  const parsed = parseScan('noise {"drops":[{"chat":"c","text":"hi","ids":["1"]},{"chat":"c","text":""}]}');
  assert.ok(parsed.ok);
  assert.equal(parsed.drops.length, 1);
});

test('an inbox entry is private: no agent is handed it until the operator shares it', async () => {
  const system = build(undefined, undefined);
  const { app } = await buildApp(system);
  await app.inject({ method: 'POST', url: '/api/inbox', payload: { text: 'finance says no' } });
  await system.inboxSorter!.settled();
  const drop = system.inbox.list()[0]!;
  const accepted = await app.inject({
    method: 'POST',
    url: `/api/inbox/${drop.id}/items/${drop.items[0]!.id}`,
    payload: { action: 'accept' },
  });
  assert.equal(accepted.statusCode, 200, accepted.body);
  system.discussions.add(
    { number: 412, title: 'Checkout revamp', kind: 'feature' },
    { kind: 'note', body: 'A shared note', author: 'operator (via Claude)' },
  );
  const before = system.discussions.read(412)!;
  const entry = before.entries.find((e) => e.private)!;
  assert.equal(entry.private, true);
  assert.match(discussionSection(before, null), /A shared note/);
  assert.doesNotMatch(discussionSection(before, null), /No new payment providers/);
  assert.ok(
    !discussionSection(before, null).includes(before.path),
    'an agent is not pointed at a file holding a private entry',
  );

  const shared = await app.inject({ method: 'POST', url: `/api/discussions/412/entries/${entry.id}/share` });
  assert.equal(shared.statusCode, 200, shared.body);
  const after = system.discussions.read(412)!;
  assert.equal(
    after.entries.some((e) => e.private),
    false,
  );
  assert.match(discussionSection(after, null), /No new payment providers/);

  const again = await app.inject({ method: 'POST', url: `/api/discussions/412/entries/${entry.id}/share` });
  assert.equal(again.statusCode, 409, 'an entry already shared is not shared twice');
  await app.close();
  system.store.close();
});
