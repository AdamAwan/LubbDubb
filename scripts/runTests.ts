import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PREFIX = 'ldt-';
const STALE_MS = 12 * 60 * 60 * 1000;

const [command, ...args] = process.argv.slice(2);
if (command === undefined) {
  console.error('usage: runTests <command> [args...]');
  process.exit(2);
}

const base = tmpdir();
for (const name of readdirSync(base)) {
  if (!name.startsWith(PREFIX)) continue;
  const path = join(base, name);
  try {
    if (Date.now() - statSync(path).mtimeMs > STALE_MS) rmSync(path, { recursive: true, force: true });
  } catch {
    // another run removed it first
  }
}

const root = mkdtempSync(join(base, PREFIX));
const cleanup = (): void => rmSync(root, { recursive: true, force: true, maxRetries: 3 });

const child = spawn(command, args, {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, TMPDIR: root, TMP: root, TEMP: root },
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal));

child.on('error', (err) => {
  console.error(err.message);
  cleanup();
  process.exit(1);
});
child.on('close', (code, signal) => {
  cleanup();
  process.exit(code ?? (signal === null ? 1 : 128));
});
