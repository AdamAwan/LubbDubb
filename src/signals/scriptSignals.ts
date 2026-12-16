import type { KeptSignal } from '../store/signals.js';
import type { Reading, ReadRow, ScriptSignal, SignalEntry } from '../types.js';
import { entryScope } from './entries.js';

// → docs/spec/signals.md#a-signal-a-script-keeps

const SUMMARY_MAX = 2_000;
const MODULE_MAX = 200;
const ENTRIES_MAX = 50;

/** A project script that keeps a signal on the pulse. */
export interface ScriptKeptSignal {
  script: string;
  signal: ScriptSignal;
}

export interface SignalScripts {
  /** Each signal once: where two scripts name one, the first by script name keeps it. */
  list(): readonly ScriptKeptSignal[];
  run(kept: ScriptKeptSignal): Promise<Reading>;
}

/** The signal a script's answered reading keeps: its summary as the headline, its rows split into entries where declared. */
export function signalFromReading(
  kept: ScriptKeptSignal,
  reading: Reading,
  fresh: { minFreshMinutes: number; maxFreshMinutes: number },
): KeptSignal {
  const { signal } = kept;
  return {
    name: signal.name,
    summary: reading.summary.trim() === '' ? `${kept.script} answered.` : reading.summary.trim().slice(0, SUMMARY_MAX),
    entries: signal.entriesBy === null ? [] : entriesFrom(reading.rows ?? [], signal.entriesBy),
    freshForMinutes: Math.min(fresh.maxFreshMinutes, Math.max(fresh.minFreshMinutes, signal.freshForMinutes)),
  };
}

/** Rows grouped by the declared field, in the order each scope first appears; a row without it is in no entry. */
function entriesFrom(rows: readonly ReadRow[], by: 'feature' | 'module'): SignalEntry[] {
  const texts = new Map<string, { entry: Omit<SignalEntry, 'summary'>; lines: string[] }>();
  for (const row of rows) {
    const scope = scopeOf(row[by], by);
    const text = typeof row['text'] === 'string' ? row['text'].trim() : '';
    if (scope === null || text === '') continue;
    const key = entryScope(scope);
    const group = texts.get(key);
    if (group !== undefined) group.lines.push(text);
    else if (texts.size < ENTRIES_MAX) texts.set(key, { entry: scope, lines: [text] });
  }
  return [...texts.values()].map(({ entry, lines }) => ({ ...entry, summary: lines.join('; ').slice(0, SUMMARY_MAX) }));
}

function scopeOf(value: unknown, by: 'feature' | 'module'): Omit<SignalEntry, 'summary'> | null {
  if (by === 'feature') {
    const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
    return typeof n === 'number' && Number.isInteger(n) && n >= 1 ? { feature: n, module: null } : null;
  }
  const name = typeof value === 'string' ? value.trim() : '';
  return name !== '' && name.length <= MODULE_MAX ? { feature: null, module: name } : null;
}
