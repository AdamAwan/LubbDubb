#!/usr/bin/env node
// One telemetry reading, reported in the project-skills script contract.
//
//   LUBBDUBB_DB=<path> node reading.mjs <query> --since <ISO time | 30m | 6h | 2d> [--param name=value ...]
//
// Prints one JSON object and exits 0: { verdict, seen, summary, rows }.
// `seen` is how many times the changed path ran. A reading that saw nothing is
// `unknown`, never `pass`.
// Exits non-zero only when the script itself cannot run (bad arguments, unknown query).
// No dependencies; Node 18 or later, any OS.

import process from 'node:process';
import { parseArgs } from 'node:util';

// LubbDubb's queries, read from a running instance's own database: its decision log
// (`decisions`), the tool calls agents make on it (`mcp_calls`) and its error log
// (`error_events`). `{since}` and every `{param}` are substituted into the text,
// quoted, before it runs.
// ---------------------------------------------------------------------------
const QUERIES = {
  'action-health': {
    describe:
      'Decisions of one action type since the release: how many were rejected as malformed. ' +
      'Needs --param action=<ACTION TYPE, e.g. dispatch_agent>.',
    text: `
SELECT outcome, count(*) AS runs FROM decisions
WHERE created_at > {since} AND json_extract(action, '$.type') = {action}
GROUP BY outcome`,
    judge(rows, { since, params }) {
      const runs = sum(rows, 'runs');
      const rejected = sum(
        rows.filter((r) => r.outcome === 'rejected'),
        'runs',
      );
      if (runs === 0) {
        return { verdict: 'unknown', seen: 0, summary: `no ${params.action} decision since ${since}` };
      }
      const rate = rejected / runs;
      const limit = 0.05;
      return {
        verdict: rate <= limit ? 'pass' : 'fail',
        seen: runs,
        summary: `${params.action}: ${rejected} rejected of ${runs} decisions since ${since} (${(rate * 100).toFixed(1)}%, limit ${limit * 100}%)`,
      };
    },
  },
  'errors': {
    describe:
      'Errors the instance logged since the release whose message contains a text, against how many pulses ran. ' +
      'Needs --param match=<TEXT IN THE MESSAGE> (an empty match counts every error).',
    text: `
SELECT 'errors' AS kind, count(*) AS n FROM error_events
WHERE created_at > {since} AND instr(message, {match}) > 0
UNION ALL
SELECT 'pulses', count(DISTINCT cycle_id) FROM decisions WHERE created_at > {since}`,
    judge(rows, { since, params }) {
      const count = (kind) => sum(
        rows.filter((r) => r.kind === kind),
        'n',
      );
      const pulses = count('pulses');
      const errors = count('errors');
      const what = params.match ? `errors containing "${params.match}"` : 'errors';
      if (pulses === 0) {
        return { verdict: 'unknown', seen: 0, summary: `no pulse decided anything since ${since}` };
      }
      return {
        verdict: errors === 0 ? 'pass' : 'fail',
        seen: pulses,
        summary: `${errors} ${what} over ${pulses} pulses since ${since}`,
      };
    },
  },
  'tool-usage': {
    describe:
      'How much agents use one tool on the LubbDubb tool channel since the release: calls, distinct agents, refusals. ' +
      'Passes when calls reach the expected number and refusals stay at or under 10%. ' +
      'Needs --param tool=<TOOL NAME> --param expect=<COUNT>.',
    text: `
SELECT count(*) AS calls, count(DISTINCT agent_id) AS agents, sum(ok = 0) AS refused FROM mcp_calls
WHERE created_at > {since} AND tool = {tool}
-- expect={expect}`,
    judge(rows, { since, params }) {
      const calls = sum(rows, 'calls');
      const refused = sum(rows, 'refused');
      const agents = sum(rows, 'agents');
      const expect = Number(params.expect);
      if (calls === 0) {
        return { verdict: 'unknown', seen: 0, summary: `${params.tool} has not been called since ${since}` };
      }
      return {
        verdict: calls >= expect && refused / calls <= 0.1 ? 'pass' : 'fail',
        seen: calls,
        summary: `${params.tool}: ${calls} calls by ${agents} agents, ${refused} refused, since ${since} (expected ${expect} calls)`,
      };
    },
  },
};

// ---------------------------------------------------------------------------
// The instance's database: LUBBDUBB_DB, else `.lubbdubb/lubbdubb-v2.sqlite` under
// the directory the instance runs in (the working directory). Opened read-only
// with Node's built-in SQLite (Node 22.5 or later). A database that is not there
// is a query that failed, so the reading is `unknown`.
// ---------------------------------------------------------------------------
async function runQuery(text) {
  const { existsSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const path = resolve(process.env.LUBBDUBB_DB ?? '.lubbdubb/lubbdubb-v2.sqlite');
  if (!existsSync(path)) throw new Error(`no LubbDubb database at ${path}: set LUBBDUBB_DB`);
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db.prepare(text).all();
  } finally {
    db.close();
  }
}

function sum(rows, column) {
  return rows.reduce((total, row) => total + (Number(row[column]) || 0), 0);
}

function fail(message) {
  process.stderr.write(`reading.mjs: ${message}\n`);
  process.stderr.write(`usage: node reading.mjs <query> --since <ISO time | 30m | 6h | 2d> [--param name=value ...]\n`);
  process.stderr.write(`queries: ${Object.keys(QUERIES).join(', ')}\n`);
  process.exit(2);
}

function parseSince(value) {
  const relative = /^(\d+)([mhd])$/.exec(value);
  if (relative) {
    const unit = { m: 60_000, h: 3_600_000, d: 86_400_000 }[relative[2]];
    return new Date(Date.now() - Number(relative[1]) * unit);
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: { since: { type: 'string' }, param: { type: 'string', multiple: true, default: [] } },
  });
} catch (err) {
  fail(err.message);
}
const [name] = parsed.positionals;
const query = QUERIES[name];
if (!query) fail(name ? `unknown query: ${name}` : 'no query named');
if (!parsed.values.since) fail('--since is required');
const sinceDate = parseSince(parsed.values.since);
if (!sinceDate) fail(`--since is not a time: ${parsed.values.since}`);
const since = sinceDate.toISOString();

const params = {};
for (const pair of parsed.values.param) {
  const eq = pair.indexOf('=');
  if (eq < 1) fail(`--param is not name=value: ${pair}`);
  params[pair.slice(0, eq)] = pair.slice(eq + 1);
}
const missing = [...query.text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((p) => p !== 'since' && !(p in params));
if (missing.length > 0)
  fail(`query ${name} needs --param ${[...new Set(missing)].map((p) => `${p}=<value>`).join(' --param ')}`);

const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;
const text = query.text.replace(/\{(\w+)\}/g, (_, p) => quote(p === 'since' ? since : params[p])).trim();

let result;
let rows;
try {
  rows = await runQuery(text);
} catch (err) {
  result = { verdict: 'unknown', seen: 0, summary: `query ${name} failed: ${err.message.split('\n')[0]}`, rows: [] };
}
if (!result && rows === null) {
  result = {
    verdict: 'unknown',
    seen: 0,
    summary: `query ${name} is not configured: edit runQuery() in reading.mjs`,
    rows: [],
  };
}
if (!result) {
  const judged = query.judge(rows, { since, params });
  result = {
    verdict: judged.seen > 0 ? judged.verdict : 'unknown',
    seen: judged.seen,
    summary: judged.summary,
    rows,
  };
}

process.stdout.write(`${JSON.stringify(result)}\n`);
