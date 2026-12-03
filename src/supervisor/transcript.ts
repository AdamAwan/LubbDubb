import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { TranscriptEntry, TranscriptUsage } from '../types.js';

// → docs/spec/06-feed.md#the-transcript

const ENTRY_CHARS = 8000;

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where a supervisor's saved conversation is read from. */
export interface SupervisorTranscripts {
  /** The session's entries in order, or null where no transcript is saved for it. */
  read(sessionId: string): Promise<TranscriptEntry[] | null>;
}

type Block = { type?: string; text?: string; thinking?: string; name?: string; input?: unknown; content?: unknown };

interface Line {
  type?: string;
  subtype?: string;
  timestamp?: string;
  isMeta?: boolean;
  isCompactSummary?: boolean;
  summary?: string;
  content?: unknown;
  message?: {
    id?: string;
    content?: unknown;
    usage?: {
      input_tokens?: number;
      cache_read_input_tokens?: number;
      cache_creation_input_tokens?: number;
      output_tokens?: number;
    };
  };
}

function clip(text: string): { text: string; truncated?: true } {
  return text.length > ENTRY_CHARS ? { text: text.slice(0, ENTRY_CHARS), truncated: true } : { text };
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return (content as Block[])
    .map((b) => (typeof b === 'string' ? b : b.type === 'text' ? (b.text ?? '') : ''))
    .filter((t) => t !== '')
    .join('\n');
}

function usageOf(line: Line): TranscriptUsage | undefined {
  const u = line.message?.usage;
  if (u === undefined) return undefined;
  const cacheRead = u.cache_read_input_tokens ?? 0;
  const cacheCreation = u.cache_creation_input_tokens ?? 0;
  return {
    input: (u.input_tokens ?? 0) + cacheRead + cacheCreation,
    cacheRead,
    cacheCreation,
    output: u.output_tokens ?? 0,
  };
}

function userEntries(line: Line, at: string | null): TranscriptEntry[] {
  if (line.isMeta === true) return [];
  const content = line.message?.content;
  if (line.isCompactSummary === true) return [{ at, role: 'compaction', ...clip(textOf(content)) }];
  if (!Array.isArray(content)) return typeof content === 'string' ? [{ at, role: 'wake', ...clip(content) }] : [];
  const out: TranscriptEntry[] = [];
  for (const block of content as Block[]) {
    if (block.type === 'tool_result') out.push({ at, role: 'tool_result', ...clip(textOf(block.content)) });
    else if (block.type === 'text' && block.text !== undefined) out.push({ at, role: 'wake', ...clip(block.text) });
  }
  return out;
}

function assistantEntries(line: Line, at: string | null): TranscriptEntry[] {
  const content = line.message?.content;
  if (!Array.isArray(content)) return [];
  const out: TranscriptEntry[] = [];
  for (const block of content as Block[]) {
    if (block.type === 'text' && block.text !== undefined) out.push({ at, role: 'assistant', ...clip(block.text) });
    else if (block.type === 'thinking' && block.thinking !== undefined)
      out.push({ at, role: 'thinking', ...clip(block.thinking) });
    else if (block.type === 'tool_use')
      out.push({
        at,
        role: 'tool_call',
        tool: block.name ?? 'tool',
        ...clip(JSON.stringify(block.input ?? {}, null, 2)),
      });
  }
  return out;
}

/**
 * Claude Code's saved session, one JSON object per line, read into what the cockpit draws. A streamed
 * assistant message is saved as one line per block, each repeating the message's usage, so usage is
 * kept on the first entry of each message only. A line that does not parse is skipped.
 */
export function parseTranscript(jsonl: string): TranscriptEntry[] {
  const entries: TranscriptEntry[] = [];
  const counted = new Set<string>();
  for (const raw of jsonl.split('\n')) {
    if (raw.trim() === '') continue;
    let line: Line;
    try {
      line = JSON.parse(raw) as Line;
    } catch {
      continue;
    }
    const at = line.timestamp ?? null;
    if (line.type === 'system' && line.subtype === 'compact_boundary') {
      entries.push({ at, role: 'compaction', text: 'The conversation was compacted here.' });
      continue;
    }
    if (line.type === 'user') entries.push(...userEntries(line, at));
    if (line.type !== 'assistant') continue;
    const made = assistantEntries(line, at);
    const id = line.message?.id;
    const usage = usageOf(line);
    if (made.length > 0 && usage !== undefined && (id === undefined || !counted.has(id))) {
      if (id !== undefined) counted.add(id);
      made[0] = { ...made[0]!, usage };
    }
    entries.push(...made);
  }
  return entries;
}

/** Claude Code keeps a project's sessions under its config directory, in a folder named for the working directory. */
export function sessionFile(configDir: string, cwd: string, sessionId: string): string {
  return join(configDir, 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'), `${sessionId}.jsonl`);
}

export class ClaudeSessionTranscripts implements SupervisorTranscripts {
  /** The last session read, kept while its file is unchanged: the cockpit re-reads the session in use often. */
  private last: { path: string; mtimeMs: number; size: number; entries: TranscriptEntry[] } | null = null;

  constructor(
    private readonly cwd: string,
    private readonly configDir: string = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'),
  ) {}

  async read(sessionId: string): Promise<TranscriptEntry[] | null> {
    if (!SESSION_ID.test(sessionId)) return null;
    const path = sessionFile(this.configDir, this.cwd, sessionId);
    try {
      const { mtimeMs, size } = await stat(path);
      const last = this.last;
      if (last !== null && last.path === path && last.mtimeMs === mtimeMs && last.size === size) return last.entries;
      const entries = parseTranscript(await readFile(path, 'utf8'));
      this.last = { path, mtimeMs, size, entries };
      return entries;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }
}
