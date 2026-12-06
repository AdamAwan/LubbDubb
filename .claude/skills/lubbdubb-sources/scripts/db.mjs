// Opens the running instance's own database read-only: LUBBDUBB_DB, else
// `.lubbdubb/lubbdubb-v2.sqlite` under the working directory. Null when it is not there.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';

export async function openInstanceDb() {
  const path = resolve(process.env.LUBBDUBB_DB ?? '.lubbdubb/lubbdubb-v2.sqlite');
  if (!existsSync(path)) return { db: null, path };
  const { DatabaseSync } = await import('node:sqlite');
  return { db: new DatabaseSync(path, { readOnly: true }), path };
}

export function answer(out) {
  process.stdout.write(`${JSON.stringify({ callId: process.env.LUBBDUBB_CALL_ID, ...out })}\n`);
}

export function sinceOf() {
  const since = process.env.LUBBDUBB_SINCE;
  return since ? new Date(since).toISOString() : new Date(Date.now() - 86_400_000).toISOString();
}
