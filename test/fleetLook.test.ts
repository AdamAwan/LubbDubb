import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/server/app.js';
import { composeSuggestion } from '../src/faultReports/suggestion.js';
import type { FleetCounts } from '../src/insights/fleetLook.js';
import { readInsightsPage } from '../src/insights/readInsights.js';
import type { ToolCallResult } from '../src/mcp/protocol.js';
import { FLEET_GOAL } from '../src/supervisor/fleet.js';
import { FakeUpstreamIssues } from '../src/tickets/fakeUpstream.js';
import type { UpstreamSuggestionPayload } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadSupervisedConfig as loadConfig } from './support/config.js';
import { ScriptedBrain } from './support/scriptedBrain.js';
import { buildSystem } from './support/system.js';

// → docs/spec/19-fleet-supervisor.md#the-daily-look, docs/spec/25-insights.md#the-fleet-look

const COUNTS: FleetCounts = {
  levels: [
    {
      level: 'feature',
      wakes: 40,
      acted: 10,
      failed: 1,
      costUsd: 4,
      costBeforeUsd: 3,
      idleCostUsd: 3,
      cacheShare: 0.8,
      inputPerWake: 20_000,
    },
  ],
  holds: { now: 2, before: 0 },
  advice: [],
};

const VOCAB = new Set(['feature', 'wakes', 'mostly', 'do', 'nothing', 'lower', 'the', 'cap', 'for']);

function text(result: ToolCallResult): string {
  return result.content.map((c) => ('text' in c ? c.text : '')).join('');
}

test('a suggestion keeps the words LubbDubb knows, leaves out a reason naming the install, and withholds text that still does', () => {
  const input = {
    subject: 'fleet:harness:supervisor-wakes',
    area: 'supervisor-wakes' as const,
    why: 'Feature wakes mostly do nothing; lower the cap for "acme-billing".',
    counts: COUNTS,
    issue: null,
  };
  const kept = composeSuggestion(input, { vocabulary: VOCAB, leaks: ['zqxcorp'], build: 'abc123' });
  assert.equal(kept.reasonLeftOut, false);
  assert.equal(kept.withheld, null);
  assert.match(kept.body, /Feature wakes mostly do nothing; lower the cap for ‹…›/);
  assert.doesNotMatch(kept.body, /acme/);
  assert.match(kept.body, /- feature: 40 wakes, 10 acted, 1 failed/);

  const numbered = composeSuggestion(
    { ...input, why: 'Feature wakes cost $4.00 at 20000 input tokens, 80% cached; lower the cap for 7 days.' },
    { vocabulary: VOCAB, leaks: [], build: 'abc123' },
  );
  assert.match(numbered.body, /Feature wakes ‹…› \$4\.00 ‹…› 20000 ‹…›, 80% ‹…›; lower the cap for ‹n›/);
  assert.match(kept.url!, /^https:\/\/github\.com\/AdamAwan\/LubbDubb\/issues\/new\?title=/);

  const leaked = composeSuggestion(
    { ...input, why: 'Feature wakes for zqxcorp do nothing.' },
    { vocabulary: new Set([...VOCAB, 'zqxcorp']), leaks: ['zqxcorp'], build: 'abc123' },
  );
  assert.equal(leaked.reasonLeftOut, true);
  assert.doesNotMatch(leaked.body, /zqxcorp/);
  assert.match(leaked.body, /Left out/);

  const comment = composeSuggestion({ ...input, issue: 41 }, { vocabulary: VOCAB, leaks: [], build: 'abc123' });
  assert.equal(comment.url, 'https://github.com/AdamAwan/LubbDubb/issues/41');

  const withheld = composeSuggestion(input, { vocabulary: VOCAB, leaks: ['zqxbuild'], build: 'zqxbuild' });
  assert.notEqual(withheld.withheld, null);
  assert.equal(withheld.url, null);
  assert.equal(withheld.body, '');
});

test('the look reads LubbDubb’s open issues; fleet_suggest files what it may, is drawn on Insights, and reaches LubbDubb scrubbed', async () => {
  const upstream = new FakeUpstreamIssues(null, [{ number: 41, title: 'Supervisor wakes cost too much' }]);
  const brain = new ScriptedBrain();
  const config = loadConfig({
    auth: { enabled: false } as never,
    dbPath: ':memory:',
    labelPrefix: 'zqxprefix',
    startPaused: true,
  });
  const system = buildSystem(config, {
    worktrees: new FakeWorktreeManager(),
    supervisorBrain: brain,
    errorMirror: () => {},
    upstream,
  });
  const refusals: string[] = [];
  let message = '';
  brain.set(async (input, call) => {
    message = input.message;
    const suggest = (args: Record<string, unknown>) => call('fleet_suggest', { reason: 'from the look', ...args });
    for (const args of [
      { target: 'harness', area: 'nowhere', why: 'x' },
      { target: 'skill', area: 'not-a-skill', why: 'x' },
      { target: 'setting', area: 'supervisor.nothing', why: 'x' },
      { target: 'setting', area: 'supervisor.wakesPerHour', why: 'x', upstreamIssue: 41 },
    ]) {
      const r = await suggest(args);
      assert.equal(r.isError, true, JSON.stringify(args));
      refusals.push(text(r));
    }
    for (const args of [
      { target: 'setting', area: 'supervisor.featureWakesPerHour', why: 'Feature wakes mostly do nothing.' },
      {
        target: 'harness',
        area: 'supervisor-wakes',
        why: 'Feature wakes for zqxprefix mostly do nothing.',
        upstreamIssue: 41,
      },
      { target: 'harness', area: 'insights', why: 'Wakes that did nothing should be drawn apart from the rest.' },
    ])
      assert.notEqual((await suggest(args)).isError, true, JSON.stringify(args));
    refusals.push(text(await suggest({ target: 'harness', area: 'feed', why: 'one too many' })));
    await call('hold', { reason: 'looked' });
  });

  const { app } = await buildApp(system);
  try {
    const look = await app.inject({ method: 'POST', url: '/api/insights/look' });
    assert.equal(look.statusCode, 202);
    system.supervisor.desk.run();
    await system.supervisor.desk.settled();

    assert.match(message, /## The daily look/);
    assert.match(message, /#41 Supervisor wakes cost too much/);
    assert.match(refusals[0]!, /not a part of LubbDubb/);
    assert.match(refusals[1]!, /not one of this project's skills/);
    assert.match(refusals[2]!, /not a setting/);
    assert.match(refusals[3]!, /harness suggestion only/);
    assert.match(refusals[4]!, /3 suggestions today/);

    const findings = readInsightsPage(system.store, system.config, Date.now()).findings;
    const setting = findings.find((f) => f.subject === 'fleet:setting:supervisor.featureWakesPerHour');
    assert.deepEqual(
      setting?.actions.map((a) => a.kind),
      ['setup'],
    );
    assert.equal(setting?.lines.at(-1)?.filedBy, 'fleet');
    const harness = findings.find((f) => f.subject === 'fleet:harness:supervisor-wakes');
    assert.deepEqual(
      harness?.actions.map((a) => a.kind),
      ['upstream'],
    );

    const read = async (subject: string): Promise<UpstreamSuggestionPayload> =>
      (
        await app.inject({ method: 'GET', url: `/api/insights/upstream?subject=${encodeURIComponent(subject)}` })
      ).json<UpstreamSuggestionPayload>();
    const comment = (await read('fleet:harness:supervisor-wakes')).suggestion!;
    assert.equal(comment.issue, 41);
    assert.match(comment.body, /Feature wakes for ‹…› mostly do nothing/, 'the install’s word is cut from the reason');
    assert.doesNotMatch(JSON.stringify(comment), /zqx/);
    const fresh = (await read('fleet:harness:insights')).suggestion!;
    assert.equal(fresh.issue, null);
    assert.equal(fresh.reasonLeftOut, false);
    assert.match(fresh.body, /Wakes that did nothing should be drawn apart from the rest/);
    assert.equal(
      (await app.inject({ method: 'GET', url: '/api/insights/upstream?subject=fleet:setting:x' })).statusCode,
      404,
    );

    for (const subject of ['fleet:harness:supervisor-wakes', 'fleet:harness:insights'])
      assert.equal(
        (await app.inject({ method: 'POST', url: '/api/insights/upstream', payload: { subject } })).statusCode,
        200,
      );
    assert.deepEqual(
      upstream.comments.map((c) => c.number),
      [41],
    );
    assert.equal(upstream.filed.length, 1);
    assert.equal(upstream.filed[0]!.title, 'Fleet look: Insights');
    assert.doesNotMatch(JSON.stringify([upstream.comments, upstream.filed]), /zqx/);
  } finally {
    await app.close();
    await system.harness.idle();
    system.store.close();
  }
});

test('the daily look waits for a day of supervisor wakes, and is refused now while the fleet supervisor is off', async () => {
  const system = buildSystem(loadConfig({ dbPath: ':memory:', startPaused: true }), {
    worktrees: new FakeWorktreeManager(),
    supervisorBrain: new ScriptedBrain(),
  });
  system.supervisor.fleetLook.run();
  assert.equal(system.store.supervisor.undeliveredEvents(FLEET_GOAL).length, 0, 'nothing woke, nothing to look at');
  system.store.supervisor.ensure(7);
  system.store.supervisor.startWake(7, 'w1');
  system.supervisor.fleetLook.run();
  assert.equal(system.store.supervisor.undeliveredEvents(FLEET_GOAL).length, 0, 'not yet a day of wakes to look at');
  system.store.close();

  const base = loadConfig({ dbPath: ':memory:' });
  const off = buildSystem(loadConfig({ dbPath: ':memory:', supervisor: { ...base.supervisor, fleet: false } }), {
    worktrees: new FakeWorktreeManager(),
    supervisorBrain: new ScriptedBrain(),
  });
  assert.deepEqual(await off.supervisor.fleetLook.now(), { ok: false, error: 'the fleet supervisor is off' });
  off.store.close();
});
