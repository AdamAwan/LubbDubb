import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AppErrorEnvironmentView, AppErrorGroupView, AppErrorsPayload } from '../web/src/types.js';
import { errorKeyIn, errorReport, errorReportSource } from '../web/src/view/appErrorReport.js';

// → docs/spec/app-errors.md#copying-an-error

const DAYS = Array.from({ length: 14 }, (_, i) => `2026-12-${String(5 + i).padStart(2, '0')}`);

function group(environment: string, over: Partial<AppErrorGroupView> = {}): AppErrorGroupView {
  return {
    environment,
    fingerprint: 'fp-1',
    title: 'FlowerBIException in Schema.GetColumn',
    operation: 'GET /reports',
    version: '4.2.0',
    frames: ['Schema.GetColumn', 'ReportBuilder.Build'],
    hasDetail: true,
    url: 'https://portal.example/problem/1',
    firstSeen: '2026-12-17T14:12:00.000Z',
    lastSeen: '2026-12-17T14:38:00.000Z',
    returnedAt: null,
    daily: DAYS.map((day, i) => ({ day, count: i === 13 ? 1964 : 0 })),
    key: 'err:acme:9f6d7464',
    state: 'new',
    count: 1964,
    ignored: false,
    snooze: null,
    spike: null,
    link: { goalRef: null, how: [], why: 'No frame matches a goal in the window.', candidates: 8, tied: [] },
    tracker: { status: 'none', ticketRef: null, note: null },
    triage: null,
    dismissed: [],
    onGoal: null,
    ...over,
  };
}

function env(environment: string, groups: AppErrorGroupView[]): AppErrorEnvironmentView {
  return {
    environment,
    band: environment,
    reading: null,
    head: {
      environment,
      sha: 'a5c5fa2000000',
      previousSha: 'f5b7ae5000000',
      observedAt: '2026-12-17T14:40:00.000Z',
      changedAt: '2026-12-17T14:02:00.000Z',
    },
    groups,
  };
}

const payload = (): AppErrorsPayload => ({
  project: 'acme',
  environments: [env('liveUs', [group('liveUs', { state: 'steady', count: 3 })]), env('liveEu', [group('liveEu')])],
  bands: [],
});

test('the error key is found in an ask’s words', () => {
  assert.equal(errorKeyIn(undefined, 'err:acme:9f6d7464 is a returned error on liveEu'), 'err:acme:9f6d7464');
  assert.equal(errorKeyIn('liveEu is throwing'), null);
});

test('the environment the ask names is the one reported, else the most moved', () => {
  assert.equal(
    errorReportSource(payload(), 'err:acme:9f6d7464', 'a returned error on liveUs')?.env.environment,
    'liveUs',
  );
  const moved = errorReportSource(payload(), 'err:acme:9f6d7464');
  assert.equal(moved?.env.environment, 'liveEu');
  assert.deepEqual(moved?.seenOn, ['liveUs', 'liveEu']);
  assert.equal(errorReportSource(payload(), 'err:acme:00000000'), null);
});

test('a new error copies as what moved, since which deploy, and the evidence', () => {
  const source = errorReportSource(payload(), 'err:acme:9f6d7464')!;
  const text = errorReport(source, { message: 'Column "Region" not found', stack: 'at Schema.GetColumn\nat Build' });
  assert.match(text, /^New error on liveEu since the deploy at 2026-12-17 14:02 UTC: it was never seen before it\./);
  for (const line of [
    'Error:       FlowerBIException in Schema.GetColumn',
    'Key:         err:acme:9f6d7464',
    'Environment: liveEu (also on liveUs)',
    'Count:       1,964 over the last 14 days',
    'First seen:  2026-12-17 14:12 UTC',
    'Deploy:      f5b7ae5 → a5c5fa2, noticed 2026-12-17 14:02 UTC',
    'Linked work: no goal: No frame matches a goal in the window. (goals in the deploy window: 8)',
    'Ticket:      none filed',
    'Telemetry:   https://portal.example/problem/1',
    '  Column "Region" not found',
    '  at Schema.GetColumn',
  ])
    assert.ok(text.includes(line), `has ${line}`);
});

test('a spike says its rate against the usual one; a sample that would not load says so', () => {
  const p = payload();
  p.environments[1]!.groups[0] = group('liveEu', { state: 'spiking', spike: { perDay: 300, baselinePerDay: 4 } });
  const text = errorReport(errorReportSource(p, 'err:acme:9f6d7464', 'liveEu')!, 'failed');
  assert.match(text, /^Error spiking on liveEu: 300\/day since the deploy against 4\/day usual \(75x\)\./);
  assert.ok(text.includes('Message and stack: could not be read, see Telemetry'));
});

test('the triage agent’s note and the query link are copied with the error', () => {
  const p = payload();
  p.environments[1]!.reading = {
    environment: 'liveEu',
    status: 'ok',
    detail: null,
    readAt: '2026-12-17T14:40:00.000Z',
    okAt: '2026-12-17T14:40:00.000Z',
    query: 'exceptions | summarize count() by problemId',
    queryLink: 'https://portal.example/query/1',
  };
  p.environments[1]!.groups[0] = group('liveEu', {
    triage: {
      verdict: 'unclear',
      goalRef: null,
      confidence: 'low',
      reason: 'No candidate touched Schema.cs.',
      note: 'Fails in Schema.GetColumn when a report names a column the tenant lacks.\nCheck first: the tenant schema.',
      at: '2026-12-17T15:00:00.000Z',
      queued: false,
      detailReadAt: null,
      detailQuery: null,
    },
  });
  const text = errorReport(errorReportSource(p, 'err:acme:9f6d7464', 'liveEu')!, null);
  assert.ok(text.includes('Query:       https://portal.example/query/1'));
  assert.ok(text.includes('What an agent found (read the code, not verified):'));
  assert.ok(text.includes('  Check first: the tenant schema.'));
  assert.ok(text.indexOf('What an agent found') < text.indexOf('Top frames:'), 'the note comes before the evidence');
});
