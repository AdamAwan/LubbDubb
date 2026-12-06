import { constants, copyFileSync, existsSync, mkdirSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

// Copies v1's database to v2's path, so v2 starts with the work v1 had in flight. The original is only
// read. → docs/spec/09-configuration.md#migrating-from-v1

export type CopyResult = { ok: true; from: string; to: string } | { ok: false; error: string };

const sidecars = (path: string): string[] => [`${path}-wal`, `${path}-shm`];

export function copyV1Database(paths: { from: string; to: string }): CopyResult {
  const from = resolve(paths.from);
  const to = resolve(paths.to);
  if (from === to) return { ok: false, error: `--from and --to are the same file (${from}); v2 must run on a copy.` };
  if (!existsSync(from)) return { ok: false, error: `there is no v1 database at ${from}.` };
  const open = sidecars(from).filter((p) => existsSync(p));
  if (open.length > 0)
    return {
      ok: false,
      error:
        `${open.join(' and ')} exist, so v1 is still running or did not shut down cleanly, and the copy could ` +
        'miss its newest writes. Stop v1 with Ctrl-C (start it and stop it once if it crashed), then run this again.',
    };
  if ([to, ...sidecars(to)].some((p) => existsSync(p)))
    return {
      ok: false,
      error: `${to} already exists. It is a v2 database with its own history; move it aside yourself if you mean to replace it.`,
    };
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to, constants.COPYFILE_EXCL);
  return { ok: true, from, to };
}

function main(): void {
  const { values } = parseArgs({
    options: {
      from: { type: 'string', default: '.lubbdubb/lubbdubb.sqlite' },
      to: { type: 'string', default: '.lubbdubb/lubbdubb-v2.sqlite' },
    },
  });
  const result = copyV1Database({ from: values.from!, to: values.to! });
  if (!result.ok) {
    process.stderr.write(`migrate:v1: refused — ${result.error}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    [
      `Copied ${result.from}`,
      `    to ${result.to}`,
      'The v1 file was only read; checking out main and starting v1 still uses it.',
      'Next: set "startPaused": true in lubbdubb.config.json, start v2, settle every orphaned run listed in',
      'the cockpit (the pulse is held until you do), read the Feed, then press Resume and remove the key.',
      '',
    ].join('\n'),
  );
}

const invoked = process.argv[1];
if (invoked !== undefined && realpathSync(invoked) === fileURLToPath(import.meta.url)) main();
