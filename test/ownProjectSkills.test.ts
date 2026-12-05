import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store/store.js';
import { repoPath, repoText } from './support/paths.js';

// → docs/spec/07-project-knowledge.md#the-starting-set

const STARTING_SET = readdirSync(repoPath('docs/project-skills'), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);
const PLACEHOLDERS = [/<YOUR\b/, /TEAM CHOICE/, /<\.\.\.>/, /<N>/, /<ACCEPTANCE>/, /<PRODUCTION>/, /<e\.g\./];

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((d) => d.isFile())
    .map((d) => join(d.parentPath, d.name));
}

test("LubbDubb's own .claude/skills holds every starting-set skill, filled in", () => {
  for (const name of STARTING_SET) {
    const own = repoPath(`.claude/skills/${name}`);
    assert.ok(existsSync(join(own, 'SKILL.md')), `.claude/skills/${name}/SKILL.md is missing`);
    for (const file of filesUnder(own)) {
      const text = readFileSync(file, 'utf8');
      for (const marker of PLACEHOLDERS)
        assert.doesNotMatch(text, marker, `${file} still carries a starting-set placeholder`);
    }
  }
});

test('the scripts LubbDubb runs unchanged are the starting set’s, byte for byte', () => {
  for (const script of ['test-local/scripts/record.mjs', 'test-release/scripts/smoke.mjs'])
    assert.equal(
      repoText(`.claude/skills/${script}`),
      repoText(`docs/project-skills/${script}`),
      `.claude/skills/${script} drifted from the starting set: change both`,
    );
});

test('every script sources.json lists is there', () => {
  const manifest = JSON.parse(repoText('.claude/skills/lubbdubb-sources/sources.json')) as {
    scripts: { path: string }[];
  };
  for (const { path } of manifest.scripts)
    assert.ok(existsSync(repoPath(`.claude/skills/lubbdubb-sources/${path}`)), `${path} is missing`);
});

function run(script: string, args: string[], env: Record<string, string>): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [repoPath(`.claude/skills/${script}`), ...args],
      { env: { ...process.env, ...env }, timeout: 20_000 },
      (err, stdout) => {
        if (err) return reject(err);
        resolve(JSON.parse(stdout.trim()) as Record<string, unknown>);
      },
    );
  });
}

function seededDb(): string {
  const path = join(mkdtempSync(join(tmpdir(), 'lubbdubb-own-skills-')), 'lubbdubb.sqlite');
  const store = new Store(path);
  const decide = (cycleId: string, outcome: 'executed' | 'rejected') =>
    store.decisions.recordDecision({
      cycleId,
      action: { type: 'escalate_to_human', reason: 'r' },
      outcome,
      detail: '',
    });
  for (let i = 0; i < 19; i += 1) decide(`cyc${i}`, 'executed');
  decide('cyc19', 'rejected');
  store.errors.recordError({ source: 'cycle', message: 'escalate failed' });
  const call = { channel: 'fleet', agentId: 'a1', taskId: null, originRef: null, durationMs: 1, args: {} } as const;
  store.mcpCalls.recordMcpCall({ ...call, tool: 'evidence_record', ok: true, error: null }, 0);
  store.mcpCalls.recordMcpCall({ ...call, tool: 'evidence_record', ok: true, error: null }, 0);
  store.close();
  return path;
}

test("watch-release reads the instance's own database, and never passes on nothing seen", async () => {
  const env = { LUBBDUBB_DB: seededDb() };
  const reading = (args: string[]) => run('watch-release/scripts/reading.mjs', [...args, '--since', '1h'], env);

  const health = await reading(['action-health', '--param', 'action=escalate_to_human']);
  assert.equal(health['verdict'], 'pass', String(health['summary']));
  assert.equal(health['seen'], 20);

  const errors = await reading(['errors', '--param', 'match=escalate']);
  assert.equal(errors['verdict'], 'fail', 'an error since the release is a fail');
  assert.equal(errors['seen'], 20, 'seen is the pulses that ran');

  const quiet = await reading(['errors', '--param', "match=it's never logged"]);
  assert.equal(quiet['verdict'], 'pass', 'a quoted match is a value, not SQL');

  const used = await reading(['tool-usage', '--param', 'tool=evidence_record', '--param', 'expect=2']);
  assert.equal(used['verdict'], 'pass');
  assert.equal(used['seen'], 2);

  const unseen = await reading(['action-health', '--param', 'action=dispatch_agent']);
  assert.deepEqual([unseen['verdict'], unseen['seen']], ['unknown', 0]);

  const nowhere = await run('watch-release/scripts/reading.mjs', ['errors', '--since', '1h', '--param', 'match='], {
    LUBBDUBB_DB: join(tmpdir(), 'no-such-lubbdubb.sqlite'),
  });
  assert.deepEqual([nowhere['verdict'], nowhere['seen']], ['unknown', 0]);
});

test("the sources scripts answer a lookup from the instance's database, echoing the call id", async () => {
  const env = {
    LUBBDUBB_DB: seededDb(),
    LUBBDUBB_CALL_ID: 'c1',
    LUBBDUBB_SINCE: new Date(Date.now() - 3_600_000).toISOString(),
  };

  const usage = await run('lubbdubb-sources/scripts/tool-usage.mjs', [], { ...env, LUBBDUBB_ARG_TOOL: 'evidence' });
  assert.equal(usage['callId'], 'c1');
  assert.equal(usage['seen'], 2);
  assert.equal((usage['rows'] as { text: string }[])[0]?.text, 'evidence_record: 2 calls by 1 agents, 0 refused');

  const errors = await run('lubbdubb-sources/scripts/recent-errors.mjs', [], { ...env, LUBBDUBB_ARG_MATCH: '' });
  assert.equal(errors['seen'], 20);
  assert.equal(errors['errors'], 1);

  const nowhere = await run('lubbdubb-sources/scripts/tool-usage.mjs', [], {
    ...env,
    LUBBDUBB_DB: join(tmpdir(), 'no-such-lubbdubb.sqlite'),
  });
  assert.equal(nowhere['seen'], 0);
});
