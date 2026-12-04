import { lastJsonObject } from '../agents/jsonAnswer.js';
import type { KeptSignal } from '../store/signals.js';
import type { SignalEntry } from '../types.js';
import { entryScope, scopeLabel } from './entries.js';

// → docs/spec/20-signals.md#the-answer

const SUMMARY_MAX = 2_000;
const LINE_MAX = 300;
const NAME_MAX = 64;
const MODULE_MAX = 200;
const SIGNALS_MAX = 30;
const ENTRIES_MAX = 50;
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type ParsedSignals =
  { ok: true; summary: string; signals: KeptSignal[]; dropped: string[] } | { ok: false; why: string };

export function parseSignals(text: string, fresh: { minFreshMinutes: number; maxFreshMinutes: number }): ParsedSignals {
  const json = lastJsonObject(text);
  if (json === null) return { ok: false, why: 'the answer held no JSON object' };
  const list = (json as { signals?: unknown }).signals;
  if (!Array.isArray(list)) return { ok: false, why: 'the answer had no "signals" list' };
  const signals: KeptSignal[] = [];
  const dropped: string[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const signal = parseSignal(raw, seen, dropped, fresh);
    if (signal === null) continue;
    if (signals.length >= SIGNALS_MAX) {
      dropped.push(signal.name);
      continue;
    }
    seen.add(signal.name);
    signals.push(signal);
  }
  const said = (json as { summary?: unknown }).summary;
  const summary = typeof said === 'string' && said.trim() !== '' ? said.trim().slice(0, LINE_MAX) : 'Refreshed.';
  return { ok: true, summary, signals, dropped };
}

function parseSignal(
  raw: unknown,
  seen: ReadonlySet<string>,
  dropped: string[],
  fresh: { minFreshMinutes: number; maxFreshMinutes: number },
): KeptSignal | null {
  const { name, summary, freshForMinutes, entries: rawEntries } = (raw ?? {}) as Record<string, unknown>;
  if (typeof name !== 'string' || name.length > NAME_MAX || !NAME.test(name) || seen.has(name)) {
    dropped.push(typeof name === 'string' ? name : JSON.stringify(raw));
    return null;
  }
  const entries = parseEntries(name, rawEntries, dropped);
  const said = typeof summary === 'string' ? summary.trim() : '';
  if (said === '' && entries.length === 0) {
    dropped.push(name);
    return null;
  }
  return {
    name,
    summary: (said === '' ? headlineOf(entries) : said).slice(0, SUMMARY_MAX),
    entries,
    freshForMinutes: clampMinutes(freshForMinutes, fresh),
  };
}

function parseEntries(signal: string, raw: unknown, dropped: string[]): SignalEntry[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    dropped.push(`${signal}: entries`);
    return [];
  }
  const entries: SignalEntry[] = [];
  const scopes = new Set<string>();
  raw.forEach((item, i) => {
    const entry = parseEntry(item);
    const scope = entry === null ? '' : entryScope(entry);
    if (entry === null || scopes.has(scope) || entries.length >= ENTRIES_MAX) {
      dropped.push(`${signal}: entry ${i + 1}`);
      return;
    }
    scopes.add(scope);
    entries.push(entry);
  });
  return entries;
}

function parseEntry(raw: unknown): SignalEntry | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const { feature, module, summary } = raw as Record<string, unknown>;
  const text = typeof summary === 'string' ? summary.trim() : '';
  const f = featureOf(feature);
  const m = moduleOf(module);
  if (text === '' || f === undefined || m === undefined || (f !== null && m !== null)) return null;
  return { feature: f, module: m, summary: text.slice(0, SUMMARY_MAX) };
}

/** Null where none is named, undefined where what is named is not a feature's number. */
function featureOf(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return null;
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : undefined;
}

/** Null where none is named, undefined where what is named is not a module's name. */
function moduleOf(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  const name = typeof value === 'string' ? value.trim() : '';
  return name !== '' && name.length <= MODULE_MAX ? name : undefined;
}

/** A signal answered with entries and no summary: its unscoped entry, else which scopes it covers. */
function headlineOf(entries: readonly SignalEntry[]): string {
  const everyone = entries.find((e) => e.feature === null && e.module === null);
  if (everyone !== undefined) return everyone.summary;
  return `Split by ${entries.map(scopeLabel).join(', ')}.`;
}

function clampMinutes(value: unknown, fresh: { minFreshMinutes: number; maxFreshMinutes: number }): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fresh.minFreshMinutes;
  return Math.min(fresh.maxFreshMinutes, Math.max(fresh.minFreshMinutes, Math.round(value)));
}
