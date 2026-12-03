#!/usr/bin/env node
// One telemetry reading, reported in the project-skills script contract.
//
//   node reading.mjs <query> --since <ISO time | 30m | 6h | 2d> [--param name=value ...]
//
// Prints one JSON object and exits 0: { verdict, seen, summary, rows }.
// `seen` is how many times the changed path ran. A reading that saw nothing is
// `unknown`, never `pass`.
// Exits non-zero only when the script itself cannot run (bad arguments, unknown query).
// No dependencies; Node 18 or later, any OS.

import process from 'node:process';
import { parseArgs } from 'node:util';

// ---------------------------------------------------------------------------
// EDIT: the team's queries. Each one returns rows; `judge` turns them into
// { verdict, seen, summary }. `{since}` and every `{param}` are substituted
// into the text before it runs.
// ---------------------------------------------------------------------------
const QUERIES = {
  'operation-health': {
    describe: 'Runs and failures of one operation since the release. Needs --param operation=<NAME>.',
    text: `
<YOUR TELEMETRY TABLE, e.g. AppRequests>
| where TimeGenerated > datetime({since})
| where Name == "{operation}"
| summarize runs = count(), failures = countif(Success == false)`,
    judge(rows, { since, params }) {
      const runs = sum(rows, 'runs');
      const failures = sum(rows, 'failures');
      if (runs === 0) {
        return { verdict: 'unknown', seen: 0, summary: `${params.operation} has not run since ${since}` };
      }
      const rate = failures / runs;
      const limit = 0.01; // EDIT: <WHAT NORMAL LOOKS LIKE FOR THIS OPERATION>
      return {
        verdict: rate <= limit ? 'pass' : 'fail',
        seen: runs,
        summary: `${params.operation}: ${failures} failures in ${runs} runs since ${since} (${(rate * 100).toFixed(2)}%, limit ${limit * 100}%)`,
      };
    },
  },
  'operation-effect': {
    describe:
      'Failure rate of one operation since the release against the same span before it. Passes when it fell. ' +
      'Needs --param operation=<NAME>.',
    text: `
<YOUR TELEMETRY TABLE, e.g. AppRequests>
| where TimeGenerated > datetime({since}) - (now() - datetime({since}))
| where Name == "{operation}"
| extend after = TimeGenerated > datetime({since})
| summarize runs = count(), failures = countif(Success == false) by after`,
    judge(rows, { since, params }) {
      const span = (after) => rows.filter((r) => String(r.after) === String(after));
      const runs = sum(span(true), 'runs');
      if (runs === 0) {
        return { verdict: 'unknown', seen: 0, summary: `${params.operation} has not run since ${since}` };
      }
      const beforeRuns = sum(span(false), 'runs');
      if (beforeRuns === 0) {
        return {
          verdict: 'unknown',
          seen: runs,
          summary: `${params.operation}: nothing before ${since} to compare with`,
        };
      }
      const rate = sum(span(true), 'failures') / runs;
      const before = sum(span(false), 'failures') / beforeRuns;
      const pct = (n) => `${(n * 100).toFixed(2)}%`;
      return {
        verdict: rate < before ? 'pass' : 'fail', // EDIT: <HOW MUCH BETTER COUNTS AS AN IMPROVEMENT>
        seen: runs,
        summary: `${params.operation}: failures ${pct(before)} before, ${pct(rate)} since ${since} (${runs} runs)`,
      };
    },
  },
  'operation-usage': {
    describe:
      'How much one operation is used since the release: runs and distinct users. Passes when distinct users ' +
      'reach the expected number. Needs --param operation=<NAME> --param expect=<N>.',
    text: `
<YOUR TELEMETRY TABLE, e.g. AppRequests>
| where TimeGenerated > datetime({since})
| where Name == "{operation}"
| summarize runs = count(), users = dcount(UserId)
// expect={expect}`,
    judge(rows, { since, params }) {
      const runs = sum(rows, 'runs');
      const users = sum(rows, 'users');
      const expect = Number(params.expect);
      if (runs === 0) {
        return { verdict: 'unknown', seen: 0, summary: `${params.operation} has not been used since ${since}` };
      }
      return {
        verdict: users >= expect ? 'pass' : 'fail',
        seen: runs,
        summary: `${params.operation}: ${users} users, ${runs} runs since ${since} (expected ${expect} users)`,
      };
    },
  },
};

// ---------------------------------------------------------------------------
// EDIT: run one query and return its rows as an array of plain objects.
// Return null while no telemetry source is configured.
//
// Example, Azure Monitor / Log Analytics through the Azure CLI (`az login` first;
// the imports go at the top of the file). The query is passed as a file so its
// text needs no quoting. On Windows `az` is `az.cmd`, which runs only through a
// shell, so the file path is quoted there.
//
//   import { execFileSync } from 'node:child_process';
//   import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
//   import { tmpdir } from 'node:os';
//   import { join } from 'node:path';
//
//   async function runQuery(text) {
//     const windows = process.platform === 'win32';
//     const dir = mkdtempSync(join(tmpdir(), 'reading-'));
//     const file = join(dir, 'query.kql');
//     writeFileSync(file, text);
//     try {
//       const out = execFileSync(
//         'az',
//         ['monitor', 'log-analytics', 'query', '--workspace', '<YOUR WORKSPACE ID>',
//          '--analytics-query', windows ? `"@${file}"` : `@${file}`, '--output', 'json'],
//         { encoding: 'utf8', shell: windows },
//       );
//       return JSON.parse(out);
//     } finally {
//       rmSync(dir, { recursive: true, force: true });
//     }
//   }
//
// Log Analytics returns numbers as strings; `sum` below accepts both.
// ---------------------------------------------------------------------------
async function runQuery(text) {
  process.stderr.write(`reading.mjs: no telemetry source configured; would have run:\n${text}\n`);
  return null;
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

const text = query.text.replace(/\{(\w+)\}/g, (_, p) => (p === 'since' ? since : params[p])).trim();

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
