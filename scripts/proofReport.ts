import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import Database from 'better-sqlite3';
import { loadConfig } from '../src/config/config.js';
import { discussionRepoFolder } from '../src/discussions/discussionFile.js';
import { MCP_SERVER_ID } from '../src/mcp/names.js';
import { sessionFile } from '../src/supervisor/transcript.js';

// Reads a deployment's own records, read-only, and prints only counts, days and verdicts for each
// finish-list item that waits on a real `claude`. → docs/spec/development.md#the-proof-report

type Level = 'fleet' | 'module' | 'feature' | 'goal';
type Verdict = 'proven' | 'partial' | 'not seen';

export interface SessionScan {
  channelOk: number;
  projectOk: number;
  projectTools: Set<string>;
  permissionRefused: number;
  toolsOk: Map<string, number>;
}

const PERMISSION = /permission|don.?t ask|dontAsk|not allowed|haven.?t granted/i;
const CHANNEL = `mcp__${MCP_SERVER_ID}__`;

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((c: { text?: unknown }) => (typeof c?.text === 'string' ? c.text : '')).join(' ');
}

function blocksOf(raw: string): Record<string, unknown>[] {
  try {
    const content = (JSON.parse(raw) as { message?: { content?: unknown } }).message?.content;
    return Array.isArray(content) ? (content as Record<string, unknown>[]) : [];
  } catch {
    return [];
  }
}

function countResult(scan: SessionScan, name: string, block: Record<string, unknown>): void {
  const own = name.startsWith(CHANNEL);
  if (block.is_error === true) {
    if (!own && PERMISSION.test(resultText(block.content))) scan.permissionRefused++;
  } else if (own) {
    scan.channelOk++;
    const tool = name.slice(CHANNEL.length);
    scan.toolsOk.set(tool, (scan.toolsOk.get(tool) ?? 0) + 1);
  } else {
    scan.projectOk++;
    scan.projectTools.add(name);
  }
}

/** What one saved Claude Code session shows about its MCP calls: names and outcomes only. */
export function scanSession(jsonl: string): SessionScan {
  const names = new Map<string, string>();
  const scan: SessionScan = {
    channelOk: 0,
    projectOk: 0,
    projectTools: new Set(),
    permissionRefused: 0,
    toolsOk: new Map(),
  };
  for (const block of jsonl.split('\n').flatMap(blocksOf)) {
    if (block.type === 'tool_use' && typeof block.id === 'string' && typeof block.name === 'string') {
      names.set(block.id, block.name);
      continue;
    }
    const name = block.type === 'tool_result' ? names.get(String(block.tool_use_id)) : undefined;
    if (name?.startsWith('mcp__')) countResult(scan, name, block);
  }
  return scan;
}

function readFlags() {
  return parseArgs({
    options: {
      db: { type: 'string' },
      'repo-root': { type: 'string' },
      'claude-dir': { type: 'string' },
      inbox: { type: 'string' },
      days: { type: 'string', default: '90' },
      out: { type: 'string' },
    },
  }).values;
}

type Flags = ReturnType<typeof readFlags>;

function configOrNull(): ReturnType<typeof loadConfig> | null {
  try {
    return loadConfig();
  } catch {
    return null;
  }
}

function settings(flags: Flags): { db: string; repoRoot: string; inbox: string | null } {
  const config = configOrNull();
  const repoRoot = resolve(flags['repo-root'] ?? config?.repoRoot ?? process.cwd());
  const db = resolve(flags.db ?? process.env.LUBBDUBB_DB ?? config?.dbPath ?? '.lubbdubb/lubbdubb-v2.sqlite');
  const inbox =
    flags.inbox ??
    (config?.discussionsDir ? join(config.discussionsDir, discussionRepoFolder(config), 'matches.json') : null);
  return { db, repoRoot, inbox };
}

const day = (iso: string | null | undefined): string | null => (iso ? iso.slice(0, 10) : null);
const latest = (dates: (string | undefined)[]): string | null =>
  day(
    dates
      .filter((d): d is string => d !== undefined)
      .sort()
      .at(-1),
  );
const verdict = (checks: boolean[]): Verdict =>
  checks.every(Boolean) ? 'proven' : checks.some(Boolean) ? 'partial' : 'not seen';

class Records {
  readonly db: Database.Database;
  constructor(
    path: string,
    readonly since: string,
  ) {
    this.db = new Database(path, { readonly: true, fileMustExist: true });
  }
  has(table: string): boolean {
    return this.db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table) !== undefined;
  }
  all<T>(table: string, sql: string, ...args: unknown[]): T[] {
    return this.has(table) ? (this.db.prepare(sql).all(...args) as T[]) : [];
  }
  events(kind: string): { payload: Record<string, unknown> }[] {
    return this.all<{ payload: string }>(
      'supervisor_events',
      `SELECT payload FROM supervisor_events WHERE kind = ? AND created_at >= ?`,
      kind,
      this.since,
    ).map((r) => ({ payload: JSON.parse(r.payload) as Record<string, unknown> }));
  }
  uses(question: string, where: string): { at: string }[] {
    return this.all<{ at: string }>(
      'label_uses',
      `SELECT at FROM label_uses WHERE question = ? AND at >= ? AND (${where})`,
      question,
      this.since,
    );
  }
}

interface Sessions {
  byLevel: Map<Level, { inWindow: number; savedOnThisMachine: number; scans: SessionScan[] }>;
  toolOk(level: Level, tool: string): number;
}

function readSessions(records: Records, claudeDir: string, cwd: string): Sessions {
  const features = new Set(
    records
      .all<{ feature: number }>('feature_supervisors', 'SELECT feature FROM feature_supervisors')
      .map((r) => r.feature),
  );
  const levelOf = (goal: number): Level =>
    goal === 0 ? 'fleet' : goal < 0 ? 'module' : features.has(goal) ? 'feature' : 'goal';
  const byLevel: Sessions['byLevel'] = new Map();
  const wakes = records.all<{ goal: number; session_id: string }>(
    'supervisor_wakes',
    `SELECT DISTINCT goal, session_id FROM supervisor_wakes WHERE session_id IS NOT NULL AND started_at >= ?`,
    records.since,
  );
  for (const { goal, session_id } of wakes) {
    const level = levelOf(goal);
    const entry = byLevel.get(level) ?? { inWindow: 0, savedOnThisMachine: 0, scans: [] };
    entry.inWindow++;
    const file = sessionFile(claudeDir, cwd, session_id);
    if (existsSync(file)) {
      entry.savedOnThisMachine++;
      entry.scans.push(scanSession(readFileSync(file, 'utf8')));
    }
    byLevel.set(level, entry);
  }
  return {
    byLevel,
    toolOk: (level, tool) => (byLevel.get(level)?.scans ?? []).reduce((n, s) => n + (s.toolsOk.get(tool) ?? 0), 0),
  };
}

function sourcesItem(sessions: Sessions) {
  const owners = (['feature', 'module'] as const).flatMap((l) => sessions.byLevel.get(l)?.scans ?? []);
  const facts = {
    ownerSessions: owners.length,
    sessionsWithBothServers: owners.filter((s) => s.channelOk > 0 && s.projectOk > 0).length,
    projectToolCallsOk: owners.reduce((n, s) => n + s.projectOk, 0),
    distinctProjectTools: new Set(owners.flatMap((s) => [...s.projectTools])).size,
    projectToolsRefusedByPermission: owners.reduce((n, s) => n + s.permissionRefused, 0),
  };
  return {
    verdict: verdict([facts.sessionsWithBothServers > 0, facts.projectToolsRefusedByPermission > 0]),
    ...facts,
  };
}

function suggestItem(records: Records, sessions: Sessions) {
  const cards = records
    .all<{ context: string; created_at: string }>(
      'escalations',
      `SELECT context, created_at FROM escalations WHERE created_at >= ?`,
      records.since,
    )
    .map((r) => ({
      at: r.created_at,
      ctx: JSON.parse(r.context) as {
        supervisor?: { kind?: string; goal?: number };
        change?: Record<string, unknown>;
      },
    }))
    .filter((c) => c.ctx.supervisor?.kind === 'story_change');
  const withField = (field: string): number => cards.filter((c) => typeof c.ctx.change?.[field] === 'string').length;
  const outcomes = records
    .events('operator_answered')
    .filter((e) => e.payload.kind === 'story_change')
    .map((e) => e.payload.outcome);
  const facts = {
    cards: cards.length,
    onOwnTicket: cards.filter((c) => c.ctx.change?.story === c.ctx.supervisor?.goal).length,
    withTitle: withField('title'),
    withDescription: withField('description'),
    withAcceptanceCriteria: withField('acceptanceCriteria'),
    written: outcomes.filter((o) => o === 'applied').length,
    notWritten: outcomes.filter((o) => o !== 'applied').length,
    featureSessionCallsOk: sessions.toolOk('feature', 'suggest_change'),
    moduleNotifyGoal: records.events('module_note').filter((e) => 'feature' in e.payload).length,
    moduleSessionNotifyGoalOk: sessions.toolOk('module', 'notify_goal'),
    lastDay: latest(cards.map((c) => c.at)),
  };
  return {
    verdict: verdict([
      facts.cards > 0,
      facts.withTitle + facts.withAcceptanceCriteria > 0,
      facts.written > 0,
      facts.moduleNotifyGoal > 0,
    ]),
    ...facts,
  };
}

function gapsItem(records: Records, sessions: Sessions) {
  const conversation = records.uses('gap', `subject LIKE 'instruct:%' AND by = 'conversation'`);
  const decline = records.uses('gap', `(subject LIKE 'plan:%' OR subject LIKE 'proof_plan:%') AND by <> 'lubbdubb'`);
  const forwarded = records.uses('source', `subject LIKE 'escalation:%' AND by <> 'lubbdubb'`);
  return {
    verdict: verdict([conversation.length > 0, decline.length > 0]),
    fromConversation: conversation.length,
    fromDeclinedPlan: decline.length,
    forwardedQuestionWithSource: forwarded.length,
    goalSessionLabelGapOk: sessions.toolOk('goal', 'label_gap'),
    lastDay: latest([...conversation, ...decline, ...forwarded].map((u) => u.at)),
  };
}

type Judgement = { judgedAt?: string; failure?: string | null; related?: unknown[] };

function matchItem(inbox: string | null, since: string, missing: string[]) {
  let judgements: Judgement[] = [];
  if (inbox === null) missing.push('no discussionsDir, so no inbox to read');
  else if (!existsSync(inbox)) missing.push('no matches.json yet');
  else {
    const all = Object.values(JSON.parse(readFileSync(inbox, 'utf8')) as Record<string, Judgement>);
    judgements = all.filter((j) => (j.judgedAt ?? '') >= since);
  }
  const succeeded = judgements.filter((j) => j.failure === null);
  return {
    verdict: verdict([succeeded.length > 0]),
    turns: judgements.length,
    succeeded: succeeded.length,
    failed: judgements.length - succeeded.length,
    withAMatch: succeeded.filter((j) => (j.related?.length ?? 0) > 0).length,
    lastDay: latest(judgements.map((j) => j.judgedAt)),
  };
}

function realRoot(repoRoot: string, missing: string[]): string {
  try {
    return realpathSync(repoRoot);
  } catch {
    missing.push('repo root not found');
    return repoRoot;
  }
}

function main(): void {
  const flags = readFlags();
  const { db, repoRoot, inbox } = settings(flags);
  if (!existsSync(db)) {
    console.error(`No LubbDubb database at ${db}; pass --db.`);
    process.exit(1);
  }
  const days = Number(flags.days);
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const missing: string[] = [];
  const claudeDir = flags['claude-dir'] ?? process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
  const cwd = realRoot(repoRoot, missing);
  if (!existsSync(join(claudeDir, 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'))))
    missing.push('no saved Claude Code sessions for this repo on this machine');
  const records = new Records(db, since);
  const sessions = readSessions(records, claudeDir, cwd);
  const report = {
    report: 'lubbdubb-proof',
    version: 1,
    generatedOn: day(new Date().toISOString()),
    windowDays: days,
    supervisorSessions: Object.fromEntries(
      [...sessions.byLevel].map(([level, { inWindow, savedOnThisMachine }]) => [
        level,
        { inWindow, savedOnThisMachine },
      ]),
    ),
    items: {
      '1 sources on a real claude': sourcesItem(sessions),
      '2 suggested change and notify_goal': suggestItem(records, sessions),
      '3 gaps from conversations and declined plans': gapsItem(records, sessions),
      '4 match turn': matchItem(inbox, since, missing),
    },
    missing,
  };
  records.db.close();
  const text = `${JSON.stringify(report, null, 2)}\n`;
  if (flags.out) writeFileSync(flags.out, text);
  process.stdout.write(text);
}

if (process.argv[1] !== undefined && /proofReport\.[jt]s$/.test(process.argv[1])) main();
