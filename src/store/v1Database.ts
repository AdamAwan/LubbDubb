import {
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { defaultConfig } from '../config/config.js';
import { textFilesRoot } from './textFiles.js';

// → docs/spec/configuration.md#migrating-from-v1

export const V1_DB_PATH = '.lubbdubb/lubbdubb.sqlite';

export const V1_BACKUP_KEEP_DAYS = 7;

export type CopyResult = { ok: true; from: string; to: string } | { ok: false; error: string };

const sidecars = (path: string): string[] => [`${path}-wal`, `${path}-shm`, `${path}-journal`];

const openSidecars = (path: string): string[] => sidecars(path).filter((p) => existsSync(p));

const v2Exists = (path: string): boolean =>
  [path, ...sidecars(path), textFilesRoot(path) ?? path].some((p) => existsSync(p));

const markerOf = (dbPath: string): string => `${resolve(dbPath)}.from-v1`;

export const isDefaultDbPath = (dbPath: string): boolean => dbPath === defaultConfig().dbPath;

export function copyV1Database(paths: { from: string; to: string }): CopyResult {
  const from = resolve(paths.from);
  const to = resolve(paths.to);
  if (from === to) return { ok: false, error: `--from and --to are the same file (${from}); v2 must run on a copy.` };
  if (!existsSync(from)) return { ok: false, error: `there is no v1 database at ${from}.` };
  const open = openSidecars(from);
  if (open.length > 0)
    return {
      ok: false,
      error:
        `${open.join(' and ')} exist, so v1 is still running or did not shut down cleanly, and the copy could ` +
        'miss its newest writes. Stop v1 with Ctrl-C (start it and stop it once if it crashed), then run this again.',
    };
  if (v2Exists(to))
    return {
      ok: false,
      error: `${to} already exists. It is a v2 database with its own history; move it aside yourself if you mean to replace it.`,
    };
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to, constants.COPYFILE_EXCL);
  return { ok: true, from, to };
}

export type Carry = { from: string; to: string; copied: boolean } | null;

function readMarker(marker: string): string | null {
  try {
    return readFileSync(marker, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export function adoptV1Database(dbPath: string, from = V1_DB_PATH): Carry {
  if (!isDefaultDbPath(dbPath)) return null;
  const marker = markerOf(dbPath);
  const carried = readMarker(marker);
  if (carried !== null) return { from: carried, to: resolve(dbPath), copied: false };
  if (v2Exists(resolve(dbPath)) || !existsSync(resolve(from))) return null;
  const result = copyV1Database({ from, to: dbPath });
  if (!result.ok)
    throw new Error(
      `Refusing to start: v1's database could not be carried over — ${result.error} ` +
        'To start v2 without v1\'s history instead, set "dbPath" in lubbdubb.config.json.',
    );
  writeFileSync(marker, result.from, { flag: 'wx' });
  return { from: result.from, to: result.to, copied: true };
}

export function finishV1Carry(carry: NonNullable<Carry>, now: Date): string | null {
  try {
    if (!existsSync(carry.from)) return null;
    const open = openSidecars(carry.from);
    if (open.length > 0)
      throw new Error(`${open.join(' and ')} exist, so v1 is running again; its file is left where it is.`);
    return retireV1Database(carry.from, now);
  } finally {
    rmSync(markerOf(carry.to), { force: true });
  }
}

const backupPrefix = (from: string): string => `${basename(from)}.migrated-`;

function retireV1Database(from: string, now: Date): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const backup = join(dirname(from), `${backupPrefix(from)}${stamp}.bak`);
  renameSync(from, backup);
  return backup;
}

export function pruneV1Backups(from: string, cutoffMs: number): string[] {
  const dir = dirname(resolve(from));
  if (!existsSync(dir)) return [];
  const prefix = backupPrefix(from);
  const pruned: string[] = [];
  for (const name of readdirSync(dir)) {
    if (!name.startsWith(prefix) || !name.endsWith('.bak')) continue;
    const stamp = name.slice(prefix.length, -'.bak'.length).replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, 'T$1:$2:$3.$4Z');
    const at = Date.parse(stamp);
    const path = join(dir, name);
    if (Number.isNaN(at) || at > cutoffMs || !statSync(path).isFile()) continue;
    rmSync(path, { force: true });
    pruned.push(path);
  }
  return pruned;
}
