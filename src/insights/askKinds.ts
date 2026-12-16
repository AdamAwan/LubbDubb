import type { AskClue, AskKindRow, AskKinds, AskReading, SlowAsk } from '../types.js';
import { issueSubtreeNumber } from '../issueOrigins.js';
import { waitedMs, type AskRecord } from './askRecords.js';

// → docs/spec/insights.md#are-your-asks-worth-your-time

/** A kind settled with a suggestion fewer times than this has no reading. */
const MIN_SUGGESTED = 5;
const SKIP_SHARE = 0.9;
const WORTH_SHARE = 0.6;
const SLOWEST = 5;
/** Others open when it was raised, from which it is a clue. */
const CROWDED = 3;
/** Words to read, from which it is a clue. */
const LONG_WORDS = 150;

const OTHER = { key: 'other', label: 'Other' };

function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!;
}

function reading(suggested: number, taken: number): AskReading | null {
  if (suggested < MIN_SUGGESTED) return null;
  const share = taken / suggested;
  return share >= SKIP_SHARE ? 'maybe_skip' : share < WORTH_SHARE ? 'worth_asking' : 'mostly_taken';
}

/** Open at `at`: raised before it and not yet settled then. */
function openAt(ask: AskRecord, at: number): boolean {
  return Date.parse(ask.openedAt) < at && (ask.settledAt === null || Date.parse(ask.settledAt) > at);
}

function cluesOf(ask: AskRecord, all: readonly AskRecord[]): AskClue[] {
  const raised = Date.parse(ask.openedAt);
  const clues: AskClue[] = [];
  const others = all.filter((a) => a !== ask && openAt(a, raised)).length;
  if (others >= CROWDED) clues.push({ kind: 'others_open', count: others });
  if (ask.recommended === false) clues.push({ kind: 'no_recommendation' });
  if ((ask.words ?? 0) >= LONG_WORDS) clues.push({ kind: 'long', words: ask.words ?? 0 });
  return clues;
}

/** Each kind of ask over the window — settled as suggested, and how long it waited — and the window's longest waits with what may explain them. */
export function buildAskKinds(asks: readonly AskRecord[], window: { from: number; to: number }): AskKinds {
  const settledIn = (a: AskRecord): boolean => {
    if (a.settledAt === null) return false;
    const at = Date.parse(a.settledAt);
    return at > window.from && at <= window.to;
  };
  const openNow = (a: AskRecord): boolean => a.open && Date.parse(a.openedAt) <= window.to;
  const waited = (a: AskRecord): number => waitedMs(a, a.settledAt === null ? window.to : Date.parse(a.settledAt));

  const bySort = new Map<string, AskRecord[]>();
  for (const a of asks) {
    if (!settledIn(a) && !openNow(a)) continue;
    const key = (a.sort ?? OTHER).key;
    bySort.set(key, [...(bySort.get(key) ?? []), a]);
  }

  const kinds: AskKindRow[] = [...bySort.values()].map((of) => {
    const settled = of.filter(settledIn);
    const suggested = settled.filter((a) => a.took !== null && a.took !== undefined);
    const taken = suggested.filter((a) => a.took === true).length;
    const waits = settled.map(waited).sort((a, b) => a - b);
    const open = of.filter(openNow);
    return {
      key: (of[0]!.sort ?? OTHER).key,
      label: (of[0]!.sort ?? OTHER).label,
      settled: settled.length,
      suggested: suggested.length,
      taken,
      reading: reading(suggested.length, taken),
      medianMs: percentile(waits, 0.5),
      slowMs: percentile(waits, 0.9),
      open: open.length,
      oldestOpenMs: open.length === 0 ? null : Math.max(...open.map(waited)),
    };
  });
  kinds.sort((a, b) => (b.medianMs ?? -1) - (a.medianMs ?? -1) || b.open - a.open || a.label.localeCompare(b.label));

  const slowest: SlowAsk[] = asks
    .filter((a) => settledIn(a) || openNow(a))
    .map((a) => ({ a, ms: waited(a) }))
    .sort((x, y) => y.ms - x.ms)
    .slice(0, SLOWEST)
    .map(({ a, ms }) => ({
      label: (a.sort ?? OTHER).label,
      title: a.title.split('\n')[0]!.trim(),
      goal: issueSubtreeNumber(a.originRef),
      raisedAt: a.openedAt,
      waitedMs: ms,
      open: a.open,
      clues: cluesOf(a, asks),
    }));

  return { kinds, slowest };
}
