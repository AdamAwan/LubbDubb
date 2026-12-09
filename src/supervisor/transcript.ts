import { open, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ErrorRecorder } from '../errorLog.js';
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
 * assistant message is saved as one line per block, each repeating the message's usage as it stood,
 * so usage is kept once per message, on its first entry, as its last line gave it. A line that does
 * not parse is skipped and handed to `onBadLine`, except a last line still being written.
 */
export function parseTranscript(jsonl: string, onBadLine?: (lineNo: number, err: unknown) => void): TranscriptEntry[] {
  const entries: TranscriptEntry[] = [];
  const holder = new Map<string, number>();
  const lines = jsonl.split('\n');
  for (const [i, raw] of lines.entries()) {
    if (raw.trim() === '') continue;
    const line = parseLine(raw, (err) => {
      if (i < lines.length - 1) onBadLine?.(i + 1, err);
    });
    if (line === null) continue;
    const at = line.timestamp ?? null;
    if (line.type === 'system' && line.subtype === 'compact_boundary') {
      entries.push({ at, role: 'compaction', text: 'The conversation was compacted here.' });
    } else if (line.type === 'user') entries.push(...userEntries(line, at));
    else if (line.type === 'assistant') addAssistant(entries, holder, line, at);
  }
  return entries;
}

function parseLine(raw: string, onBad: (err: unknown) => void): Line | null {
  try {
    return JSON.parse(raw) as Line;
  } catch (err) {
    onBad(err);
    return null;
  }
}

/** `holder` maps a message id to the entry carrying its usage, which each later line of the message updates. */
function addAssistant(entries: TranscriptEntry[], holder: Map<string, number>, line: Line, at: string | null): void {
  const made = assistantEntries(line, at);
  const id = line.message?.id;
  const usage = usageOf(line);
  const held = id === undefined ? undefined : holder.get(id);
  if (usage !== undefined && held !== undefined) entries[held] = { ...entries[held]!, usage };
  else if (usage !== undefined && made.length > 0) {
    if (id !== undefined) holder.set(id, entries.length);
    made[0] = { ...made[0]!, usage };
  }
  entries.push(...made);
}

/** Claude Code keeps a project's sessions under its config directory, in a folder named for the working directory. */
export function sessionFile(configDir: string, cwd: string, sessionId: string): string {
  return join(configDir, 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'), `${sessionId}.jsonl`);
}

export class ClaudeSessionTranscripts implements SupervisorTranscripts {
  /** The last session read, kept while its file is unchanged: the cockpit re-reads the session in use often. */
  private last: { path: string; mtimeMs: number; size: number; entries: TranscriptEntry[] } | null = null;
  private readonly reported = new Set<string>();
  private root: Promise<string> | null = null;

  constructor(
    private readonly cwd: string,
    private readonly errors: ErrorRecorder,
    private readonly configDir: string = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'),
  ) {}

  async read(sessionId: string): Promise<TranscriptEntry[] | null> {
    if (!SESSION_ID.test(sessionId)) return null;
    // Claude Code names the folder for its working directory with symlinks resolved.
    this.root ??= realpath(this.cwd).catch(() => this.cwd);
    const path = sessionFile(this.configDir, await this.root, sessionId);
    const file = await open(path, 'r').catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return null;
      throw err;
    });
    if (file === null) return null;
    try {
      const { mtimeMs, size } = await file.stat();
      const last = this.last;
      if (last !== null && last.path === path && last.mtimeMs === mtimeMs && last.size === size) return last.entries;
      const entries = parseTranscript(await file.readFile('utf8'), (lineNo, err) => this.bad(sessionId, lineNo, err));
      this.last = { path, mtimeMs, size, entries };
      return entries;
    } finally {
      await file.close();
    }
  }

  private bad(sessionId: string, lineNo: number, err: unknown): void {
    if (this.reported.has(sessionId)) return;
    this.reported.add(sessionId);
    this.errors.record({
      source: 'runtime',
      message: `supervisor transcript ${sessionId}: line ${lineNo} does not parse, and was skipped`,
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}
