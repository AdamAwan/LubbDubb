import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { issueOriginRef } from '../issueOrigins.js';
import type { LocalQueueCapture, LocalQueueEntry } from '../types.js';
import { mediaKind } from '../validation/media.js';
import { validationGoalDir } from '../validation/resources.js';

// → docs/spec/37-the-local-queue.md#what-a-run-records

const MAX_DEPTH = 3;
const MAX_FILES = 60;

/** The folder a run saves its captures in, inside its goal's validation directory. Null before it has run. */
export function runCaptureDir(validationRoot: string, entry: Pick<LocalQueueEntry, 'goal' | 'runId'>): string | null {
  if (entry.runId === null) return null;
  return join(validationGoalDir(validationRoot, issueOriginRef('root', entry.goal)), entry.runId);
}

/** Every video and screenshot under the run's folder, by name. Nothing else in it is ever listed. */
export function listRunCaptures(
  validationRoot: string,
  entry: Pick<LocalQueueEntry, 'goal' | 'runId'>,
): LocalQueueCapture[] {
  const dir = runCaptureDir(validationRoot, entry);
  if (dir === null) return [];
  const found: LocalQueueCapture[] = [];
  walk(dir, '', 0, found);
  return found.sort((a, b) => a.name.localeCompare(b.name)).slice(0, MAX_FILES);
}

function walk(dir: string, prefix: string, depth: number, found: LocalQueueCapture[]): void {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const name = prefix === '' ? e.name : `${prefix}/${e.name}`;
    if (e.isDirectory() && depth < MAX_DEPTH) walk(join(dir, e.name), name, depth + 1, found);
    if (!e.isFile()) continue;
    const kind = mediaKind(e.name);
    if (kind !== null) found.push({ name, kind, item: prefix === '' ? null : (prefix.split('/')[0] ?? null) });
  }
}
