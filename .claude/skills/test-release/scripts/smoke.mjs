#!/usr/bin/env node
// Smoke check: one HTTP GET, reported in the project-skills script contract.
//
//   node smoke.mjs --url <URL> [--expect 200] [--contains <text>] [--timeout 15]
//   SMOKE_URL=<URL> node smoke.mjs
//
// Prints one JSON object and exits 0: { verdict, seen, summary, rows }.
// Exits non-zero only when the script itself cannot run (bad arguments).
// No dependencies; Node 18 or later, any OS.

import process from 'node:process';
import { URL } from 'node:url';
import { parseArgs } from 'node:util';

function usage(message) {
  process.stderr.write(
    `smoke.mjs: ${message}\nusage: node smoke.mjs --url <URL> [--expect 200] [--contains <text>] [--timeout 15]\n`,
  );
  process.exit(2);
}

let values;
try {
  ({ values } = parseArgs({
    options: {
      url: { type: 'string' },
      expect: { type: 'string', default: '200' },
      contains: { type: 'string' },
      timeout: { type: 'string', default: '15' },
    },
  }));
} catch (err) {
  usage(err.message);
}

const url = values.url ?? process.env.SMOKE_URL;
if (!url) usage('no URL: pass --url or set SMOKE_URL');
try {
  new URL(url);
} catch {
  usage(`not a URL: ${url}`);
}
const expect = Number(values.expect);
const timeoutMs = Number(values.timeout) * 1000;
if (!Number.isInteger(expect)) usage(`--expect is not a status code: ${values.expect}`);
if (!(timeoutMs > 0)) usage(`--timeout is not a number of seconds: ${values.timeout}`);

const started = Date.now();
let result;
try {
  const res = await globalThis.fetch(url, { redirect: 'follow', signal: globalThis.AbortSignal.timeout(timeoutMs) });
  const body = await res.text();
  const ms = Date.now() - started;
  const statusOk = res.status === expect;
  const containsOk = values.contains === undefined || body.includes(values.contains);
  const problems = [];
  if (!statusOk) problems.push(`status ${res.status}, expected ${expect}`);
  if (!containsOk) problems.push(`body does not contain ${JSON.stringify(values.contains)}`);
  result = {
    verdict: problems.length === 0 ? 'pass' : 'fail',
    seen: 1,
    summary:
      problems.length === 0 ? `GET ${url} answered ${res.status} in ${ms} ms` : `GET ${url}: ${problems.join('; ')}`,
    rows: [{ url, status: res.status, ms, contains: values.contains ?? null, containsOk, body: body.slice(0, 500) }],
  };
} catch (err) {
  const reason =
    err.name === 'TimeoutError' ? `no answer within ${timeoutMs / 1000} s` : (err.cause?.code ?? err.message);
  result = {
    verdict: 'unknown',
    seen: 0,
    summary: `GET ${url}: could not reach it from here (${reason})`,
    rows: [{ url, error: String(err.cause ?? err) }],
  };
}

process.stdout.write(`${JSON.stringify(result)}\n`);
