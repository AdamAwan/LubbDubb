import type Database from 'better-sqlite3';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

// → docs/spec/39-text-out-of-the-store.md

/** Large write-once text kept beside the database, one gzip file per id. */
export interface TextFiles {
  /** Replaces the whole text of `id`. */
  write(id: string, text: string): void;
  /** Adds to the end of `id`'s text, creating it if needed. */
  append(id: string, text: string): void;
  read(id: string): string | null;
  /** @returns whether there was a file to remove. */
  remove(id: string): boolean;
  ids(): string[];
}

/** The folder a store's text files live in: `<dbPath>-files`, beside its `-wal` and `-shm`. */
export function textFilesRoot(dbPath: string): string | null {
  return dbPath === ':memory:' || dbPath === '' ? null : `${dbPath}-files`;
}

export function openTextFiles(root: string | null, kind: string): TextFiles {
  return root === null ? new MemoryTextFiles() : new GzipTextFiles(join(root, kind));
}

const PLAIN_ID = /^[A-Za-z0-9_-]{1,120}$/;
const SUFFIX = '.gz';

function fileName(id: string): string {
  return `${PLAIN_ID.test(id) ? id : `~${Buffer.from(id).toString('base64url')}`}${SUFFIX}`;
}

function idOf(name: string): string {
  const stem = name.slice(0, -SUFFIX.length);
  return stem.startsWith('~') ? Buffer.from(stem.slice(1), 'base64url').toString() : stem;
}

function isMissing(err: unknown): boolean {
  return (err as NodeJS.ErrnoException).code === 'ENOENT';
}

class GzipTextFiles implements TextFiles {
  private made = false;

  constructor(private readonly dir: string) {}

  write(id: string, text: string): void {
    this.ensureDir();
    const path = join(this.dir, fileName(id));
    const temp = `${path}.tmp`;
    writeFileSync(temp, gzipSync(text));
    renameSync(temp, path);
  }

  append(id: string, text: string): void {
    this.ensureDir();
    appendFileSync(join(this.dir, fileName(id)), gzipSync(text));
  }

  read(id: string): string | null {
    let bytes: Buffer;
    try {
      bytes = readFileSync(join(this.dir, fileName(id)));
    } catch (err) {
      if (isMissing(err)) return null;
      throw err;
    }
    return bytes.length === 0 ? '' : gunzipSync(bytes).toString();
  }

  remove(id: string): boolean {
    try {
      unlinkSync(join(this.dir, fileName(id)));
      return true;
    } catch (err) {
      if (isMissing(err)) return false;
      throw err;
    }
  }

  ids(): string[] {
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch (err) {
      if (isMissing(err)) return [];
      throw err;
    }
    return names.filter((n) => n.endsWith(SUFFIX)).map(idOf);
  }

  private ensureDir(): void {
    if (this.made) return;
    mkdirSync(this.dir, { recursive: true });
    this.made = true;
  }
}

class MemoryTextFiles implements TextFiles {
  private readonly texts = new Map<string, string>();

  write(id: string, text: string): void {
    this.texts.set(id, text);
  }

  append(id: string, text: string): void {
    this.texts.set(id, (this.texts.get(id) ?? '') + text);
  }

  read(id: string): string | null {
    return this.texts.get(id) ?? null;
  }

  remove(id: string): boolean {
    return this.texts.delete(id);
  }

  ids(): string[] {
    return [...this.texts.keys()];
  }
}

function hasTable(db: Database.Database, name: string): boolean {
  return db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name=?`).get(name) !== undefined;
}

function hasPromptColumn(db: Database.Database): boolean {
  return (db.prepare(`PRAGMA table_info(tasks)`).all() as { name: string }[]).some((c) => c.name === 'prompt');
}

/**
 * Writes what an older database kept in `agent_transcripts`, `task_prompts` and v1's `tasks.prompt`
 * to files, then drops the two tables. A file is written whole, so a boot interrupted part-way
 * writes the same files again on the next one.
 */
export function moveTextOutOfTables(
  db: Database.Database,
  files: { transcripts: TextFiles; prompts: TextFiles },
): void {
  if (hasTable(db, 'agent_transcripts')) {
    const rows = db
      .prepare(`SELECT agent_id, chunk FROM agent_transcripts ORDER BY agent_id, seq`)
      .iterate() as IterableIterator<{ agent_id: string; chunk: string }>;
    let agent: string | null = null;
    let chunks: string[] = [];
    for (const row of rows) {
      if (row.agent_id !== agent) {
        if (agent !== null) files.transcripts.write(agent, chunks.join(''));
        agent = row.agent_id;
        chunks = [];
      }
      chunks.push(row.chunk);
    }
    if (agent !== null) files.transcripts.write(agent, chunks.join(''));
    db.exec(`DROP TABLE agent_transcripts`);
  }
  const prompts: string[] = [];
  if (hasTable(db, 'task_prompts')) prompts.push(`SELECT task_id AS id, prompt FROM task_prompts WHERE prompt <> ''`);
  if (hasTable(db, 'tasks') && hasPromptColumn(db)) prompts.push(`SELECT id, prompt FROM tasks WHERE prompt <> ''`);
  for (const sql of prompts)
    for (const row of db.prepare(sql).iterate() as IterableIterator<{ id: string; prompt: string }>)
      files.prompts.write(row.id, row.prompt);
  if (hasTable(db, 'task_prompts')) db.exec(`DROP TABLE task_prompts`);
}
