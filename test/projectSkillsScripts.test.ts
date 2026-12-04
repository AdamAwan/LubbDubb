import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { repoPath } from './support/paths.js';

interface Ran {
  code: number | null;
  out: Record<string, unknown>;
}

function runScript(script: string, args: string[], cwd?: string): Promise<Ran> {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [repoPath(`docs/project-skills/${script}`), ...args],
      { cwd, timeout: 20_000 },
      (err, stdout) => {
        const code = err === null ? 0 : typeof err.code === 'number' ? err.code : null;
        try {
          resolve({ code, out: JSON.parse(stdout.trim()) as Record<string, unknown> });
        } catch (parseErr) {
          reject(new Error(`${script} did not print one JSON object (exit ${code}): ${stdout}`, { cause: parseErr }));
        }
      },
    );
  });
}

function assertContract({ code, out }: Ran, script: string): void {
  assert.equal(code, 0, `${script} exits zero when it ran`);
  assert.ok(['pass', 'fail', 'unknown'].includes(out['verdict'] as string), `${script} answers a verdict`);
  assert.ok(Number.isInteger(out['seen']) && (out['seen'] as number) >= 0, `${script} reports "seen" as a field`);
  assert.equal(typeof out['summary'], 'string', `${script} answers a summary`);
  assert.ok(Array.isArray(out['rows']), `${script} answers its rows`);
  if (out['seen'] === 0) assert.notEqual(out['verdict'], 'pass', `${script} said pass with nothing seen`);
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
}

test('the smoke check passes only on an answer it saw, and a host it cannot reach is unknown with seen 0', async () => {
  const server = createServer((_req, res) => res.end('hello'));
  const port = await listen(server);
  try {
    const seen = await runScript('test-release/scripts/smoke.mjs', ['--url', `http://127.0.0.1:${port}/`]);
    assertContract(seen, 'smoke.mjs');
    assert.equal(seen.out['verdict'], 'pass');
    assert.equal(seen.out['seen'], 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  const unreached = await runScript('test-release/scripts/smoke.mjs', ['--url', `http://127.0.0.1:${port}/`]);
  assertContract(unreached, 'smoke.mjs');
  assert.equal(unreached.out['seen'], 0);
  assert.equal(unreached.out['verdict'], 'unknown');
});

test('every reading of the unconfigured telemetry script is unknown with seen 0, never pass', async () => {
  const params: Record<string, string[]> = {
    'operation-health': ['--param', 'operation=export'],
    'operation-effect': ['--param', 'operation=export'],
    'operation-usage': ['--param', 'operation=export', '--param', 'expect=5'],
  };
  for (const [query, extra] of Object.entries(params)) {
    const ran = await runScript('watch-release/scripts/reading.mjs', [query, '--since', '6h', ...extra]);
    assertContract(ran, `reading.mjs ${query}`);
    assert.equal(ran.out['seen'], 0);
    assert.equal(ran.out['verdict'], 'unknown');
  }
});

test('the recorded local test with no Playwright to drive a browser is unknown with seen 0', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'lubbdubb-record-'));
  const ran = await runScript(
    'test-local/scripts/record.mjs',
    ['--start', 'node -e 0', '--out', join(cwd, 'out')],
    cwd,
  );
  assertContract(ran, 'record.mjs');
  assert.equal(ran.out['seen'], 0);
  assert.equal(ran.out['verdict'], 'unknown');
});
