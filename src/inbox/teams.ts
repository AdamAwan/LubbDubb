import { EFFORT_LEVELS, modelArgs, STREAM_TRANSPORT_ARGS } from '../agents/agentProtocol.js';
import { DISALLOWED_TOOLS, HeadlessTurns, type TurnOutcome } from '../agents/headlessTurn.js';
import type { ProcessReaper } from '../agents/processTree.js';
import type { Spawner } from '../agents/streamJsonSession.js';
import type { InboxTeamsConfig } from './policy.js';
import type { ErrorRecorder } from '../errorLog.js';
import { failure } from '../primitives.js';
import { lastJsonObject } from '../agents/jsonAnswer.js';
import type { TeamsScanState, TeamsScanStatus } from '../types.js';
import type { InboxFiles } from './inboxFiles.js';

// → docs/spec/inbox.md#teams

const TEAMS_SCAN_MODEL = 'sonnet';
const TEAMS_SCAN_EFFORT = 'low';
const DEFAULT_EVERY_MINUTES = 30;
const FIRST_LOOK_MS = 24 * 60 * 60_000;
const HOUR_MS = 60 * 60_000;
const MAX_DROPS = 20;
const TEXT_MAX = 20_000;
const SEEN_KEPT = 2_000;
const ONE_MCP_TOOL = /^mcp__[^*]+__[^*_][^*]*$/;
const NOT_READING = ['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch', 'Task', 'Agent'];

export interface TeamsSettings {
  mcpConfig: string;
  readTools: string[];
  chats: string[];
  everyMinutes: number;
  model: string;
  effort: string;
}

function names(list: readonly string[] | undefined): string[] {
  return (list ?? []).map((n) => n.trim()).filter((n) => n !== '');
}

/** The usable Teams settings, or why Teams stays off; null where nothing about Teams is configured. */
export function teamsSettings(config: InboxTeamsConfig | undefined): { ok: TeamsSettings } | { off: string } | null {
  if (config === undefined) return null;
  const mcpConfig = config.mcpConfig?.trim() ?? '';
  const readTools = names(config.readTools);
  const chats = names(config.chats);
  if (readTools.length === 0) return { off: 'inboxTeams.readTools names no tool' };
  const bad = readTools.find((t) => !ONE_MCP_TOOL.test(t));
  if (bad !== undefined)
    return { off: `inboxTeams.readTools may name only single MCP tools, mcp__<server>__<tool>; "${bad}" is not one` };
  if (mcpConfig === '' && !readTools.every(connectorTool))
    return { off: 'inboxTeams.mcpConfig is not set, and not every read tool is a claude.ai connector’s' };
  if (chats.length === 0) return { off: 'inboxTeams.chats names no chat' };
  const every = config.everyMinutes ?? DEFAULT_EVERY_MINUTES;
  const everyMinutes = Number.isFinite(every) ? Math.max(5, every) : DEFAULT_EVERY_MINUTES;
  const turn = scanModel(config);
  if ('off' in turn) return turn;
  return { ok: { mcpConfig, readTools, chats, everyMinutes, ...turn } };
}

function connectorTool(name: string): boolean {
  return name.startsWith('mcp__claude_ai_');
}

function scanModel(config: InboxTeamsConfig): { model: string; effort: string } | { off: string } {
  if (config.model !== undefined && typeof config.model !== 'string')
    return { off: `inboxTeams.model must be a model name; got ${JSON.stringify(config.model)}` };
  const effort = config.effort ?? TEAMS_SCAN_EFFORT;
  if (typeof effort !== 'string' || (effort.trim() !== '' && !EFFORT_LEVELS.includes(effort)))
    return {
      off: `inboxTeams.effort must be one of ${EFFORT_LEVELS.join(', ')}, or empty; got ${JSON.stringify(effort)}`,
    };
  return { model: config.model?.trim() || TEAMS_SCAN_MODEL, effort };
}

export interface TeamsScanner {
  scan(input: { message: string }): Promise<TurnOutcome>;
  stop?(): void;
}

function teamsScanArgs(systemPrompt: string, settings: TeamsSettings): string[] {
  return [
    ...STREAM_TRANSPORT_ARGS,
    '--append-system-prompt',
    systemPrompt,
    ...(settings.mcpConfig === '' ? [] : ['--mcp-config', settings.mcpConfig]),
    ...(settings.readTools.some(connectorTool) ? [] : ['--strict-mcp-config']),
    '--setting-sources',
    '',
    '--permission-mode',
    'dontAsk',
    '--allowedTools',
    settings.readTools.join(','),
    '--disallowedTools',
    [...DISALLOWED_TOOLS, ...NOT_READING].join(','),
    ...modelArgs(settings.model, settings.effort),
  ];
}

export class ClaudeTeamsScanner implements TeamsScanner {
  private readonly turns: HeadlessTurns;

  constructor(
    private readonly deps: {
      command: string;
      cwd: string;
      systemPrompt: () => string;
      settings: TeamsSettings;
      spawn: Spawner;
      reap: ProcessReaper;
    },
  ) {
    this.turns = new HeadlessTurns(deps);
  }

  scan(input: { message: string }): Promise<TurnOutcome> {
    return this.turns.run(
      teamsScanArgs(this.deps.systemPrompt(), this.deps.settings),
      input.message,
      this.deps.settings.readTools,
    );
  }

  stop(): void {
    this.turns.stop();
  }
}

function renderScanMessage(chats: readonly string[], since: string | null, now: Date): string {
  const from = since ?? new Date(now.getTime() - FIRST_LOOK_MS).toISOString();
  return [
    '# Read these Teams chats for the inbox',
    '',
    `Messages sent after ${from} (it is now ${now.toISOString()}).`,
    '',
    ...chats.map((chat) => `- ${chat}`),
  ].join('\n');
}

interface ScannedDrop {
  chat: string;
  from: string | null;
  text: string;
  ids: string[];
}

function line(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Reads the scan turn's answer: one drop per conversation worth keeping. */
export function parseScan(
  answer: string,
): { ok: true; drops: ScannedDrop[]; leftOut: number } | { ok: false; why: string } {
  const json = lastJsonObject(answer);
  if (json === null) return { ok: false, why: 'the answer held no JSON object' };
  const raw = (json as { drops?: unknown }).drops;
  if (!Array.isArray(raw)) return { ok: false, why: 'the answer had no "drops" list' };
  const drops: ScannedDrop[] = [];
  for (const entry of raw.slice(0, MAX_DROPS)) {
    const e = (entry ?? {}) as Record<string, unknown>;
    const text = line(e.text, TEXT_MAX);
    if (text === '') continue;
    const ids = Array.isArray(e.ids) ? e.ids.filter((id): id is string => typeof id === 'string' && id !== '') : [];
    drops.push({ chat: line(e.chat, 200) || 'Teams', from: line(e.from, 200) || null, text, ids });
  }
  return { ok: true, drops, leftOut: Math.max(0, raw.length - MAX_DROPS) };
}

interface TeamsScanDeskDeps {
  files: InboxFiles;
  scanner: TeamsScanner;
  settings: TeamsSettings;
  errors: ErrorRecorder;
  /** A drop was saved: the sorter looks for it. */
  saved: () => void;
  now?: () => number;
}

/** Reads the named Teams chats on a timer, read-only, and saves what is worth keeping as drops. */
export class TeamsScanDesk {
  private running: Promise<void> | null = null;
  private pausedUntil = 0;
  private stopped = false;
  private state: TeamsScanState;
  private readonly now: () => number;

  constructor(private readonly d: TeamsScanDeskDeps) {
    this.now = d.now ?? Date.now;
    this.state = d.files.readTeamsState();
  }

  stop(): void {
    this.stopped = true;
    this.d.scanner.stop?.();
  }

  /** @public awaited by tests: resolves once no scan is running. */
  async settled(): Promise<void> {
    while (this.running !== null) await this.running;
  }

  status(): TeamsScanStatus {
    const { seen: _seen, ...state } = this.state;
    return {
      ...state,
      chats: this.d.settings.chats,
      everyMinutes: this.d.settings.everyMinutes,
      scanning: this.running !== null,
    };
  }

  /** On the cycle: scans when the last try is older than the interval. */
  run(): void {
    const last = Date.parse(this.state.lastTriedAt ?? '');
    const due = !Number.isFinite(last) || this.now() - last >= this.d.settings.everyMinutes * 60_000;
    if (due) this.scanNow();
  }

  /** Scans now, unless one is running, sorting is paused for a usage limit, or the desk stopped. */
  scanNow(): boolean {
    if (this.running !== null || this.stopped || !this.d.files.enabled || this.now() < this.pausedUntil) return false;
    const started = new Date(this.now());
    const since = this.state.lastScanAt;
    try {
      this.save({ lastTriedAt: started.toISOString() });
    } catch (error) {
      this.d.errors.record({ source: 'cycle', message: 'Starting a Teams scan failed.', detail: failure(error) });
      return false;
    }
    const message = renderScanMessage(this.d.settings.chats, since, started);
    this.running = Promise.resolve()
      .then(() => this.d.scanner.scan({ message }))
      .catch((err: unknown): TurnOutcome => ({ kind: 'failed', why: (err as Error).message, usage: null }))
      .then((outcome) => this.record(outcome, started))
      .catch((error: unknown) => {
        this.d.errors.record({ source: 'cycle', message: 'Recording a Teams scan failed.', detail: failure(error) });
      })
      .finally(() => {
        this.running = null;
      });
    return true;
  }

  private record(outcome: TurnOutcome, started: Date): void {
    if (this.stopped) return;
    if (outcome.kind === 'limited') {
      const reset = outcome.resetsAt === null ? NaN : Date.parse(outcome.resetsAt);
      this.pausedUntil = Number.isFinite(reset) ? reset : this.now() + HOUR_MS;
      this.save({ failure: 'paused for a usage limit' });
      return;
    }
    const parsed = outcome.kind !== 'ok' ? { ok: false as const, why: outcome.why } : parseScan(outcome.text ?? '');
    if (!parsed.ok) {
      this.save({ failure: parsed.why });
      this.d.errors.record({ source: 'cycle', message: `A Teams scan failed: ${parsed.why}`, detail: null });
      return;
    }
    const seen = new Set(this.state.seen);
    let saved = 0;
    try {
      for (const drop of parsed.drops) {
        if (drop.ids.length > 0 && drop.ids.every((id) => seen.has(id))) continue;
        this.d.files.create({ text: drop.text, from: drop.from, about: null, images: [], teams: { chat: drop.chat } });
        for (const id of drop.ids) {
          seen.delete(id);
          seen.add(id);
        }
        saved++;
      }
    } finally {
      const whole = parsed.leftOut === 0;
      this.save({
        lastScanAt: whole ? started.toISOString() : this.state.lastScanAt,
        failure: whole ? null : `${parsed.leftOut} more conversations did not fit; the next read covers the same time`,
        seen: [...seen].slice(-SEEN_KEPT),
      });
      if (saved > 0) this.d.saved();
    }
  }

  private save(change: Partial<TeamsScanState>): void {
    const next = { ...this.state, ...change };
    this.d.files.saveTeamsState(next);
    this.state = next;
  }
}
