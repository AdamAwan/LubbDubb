import type { AskClue, AskKindRow, AskKinds, AskReading, SlowAsk } from '../types.js';
import { issueSubtreeNumber } from '../issueOrigins.js';
import { firstLine } from '../primitives.js';
import { median, quantile } from './agentTime.js';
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

function reading(suggested: number, taken: number): AskReading | null {
  if (suggested < MIN_SUGGESTED) return null;
  const share = taken / suggested;
  return share >= SKIP_SHARE ? 'maybe_skip' : share < WORTH_SHARE ? 'worth_asking' : 'mostly_taken';
}

/** Open at `at`: raised before it and not yet settled then. A dismissed escalation has no settle time, so is never counted. */
function openAt(ask: AskRecord, at: number): boolean {
  if (!ask.open && ask.settledAt === null) return false;
  return Date.parse(ask.openedAt) < at && (ask.settledAt === null || Date.parse(ask.settledAt) > at);
}

function cluesOf(ask: AskRecord, all: readonly AskRecord[]): AskClue[] {
  const raised = Date.parse(ask.openedAt);
  const clues: AskClue[] = [];
  const others = all.filter((a) => a !== ask && openAt(a, raised)).length;
  if (others >= CROWDED) clues.push({ kind: 'others_open', count: others });
  if (ask.recommended === false) clues.push({ kind: 'no_recommendation' });
  const words = ask.words ?? 0;
  if (words >= LONG_WORDS) clues.push({ kind: 'long', words });
  return clues;
}

/** Each kind of ask over the window — settled as suggested, and how long it waited — and the window's longest waits with what may explain them. */
export function buildAskKinds(asks: readonly AskRecord[], window: { from: number; to: number }): AskKinds {
  const counted: Counted[] = [];
  for (const ask of asks) {
    const settledAt = ask.settledAt === null ? null : Date.parse(ask.settledAt);
    const settled = settledAt !== null && settledAt > window.from && settledAt <= window.to;
    const openNow = ask.open && Date.parse(ask.openedAt) <= window.to;
    if (settled || openNow)
      counted.push({ ask, sort: ask.sort ?? OTHER, settled, openNow, waited: waitedMs(ask, settledAt ?? window.to) });
  }

  const bySort = new Map<string, Counted[]>();
  for (const c of counted) {
    const group = bySort.get(c.sort.key);
    if (group === undefined) bySort.set(c.sort.key, [c]);
    else group.push(c);
  }

  const kinds: AskKindRow[] = [...bySort.values()].map((of) => {
    const settled = of.filter((c) => c.settled);
    const suggested = settled.filter((c) => typeof c.ask.took === 'boolean');
    const taken = suggested.filter((c) => c.ask.took === true).length;
    const waits = settled.map((c) => c.waited);
    const open = of.filter((c) => c.openNow);
    return {
      ...of[0]!.sort,
      settled: settled.length,
      suggested: suggested.length,
      taken,
      reading: reading(suggested.length, taken),
      medianMs: median(waits),
      slowMs: quantile(waits, 0.9),
      open: open.length,
      oldestOpenMs: open.length === 0 ? null : Math.max(...open.map((c) => c.waited)),
    };
  });
  kinds.sort((a, b) => (b.medianMs ?? -1) - (a.medianMs ?? -1) || b.open - a.open || a.label.localeCompare(b.label));

  const slowest: SlowAsk[] = [...counted]
    .sort((x, y) => y.waited - x.waited)
    .slice(0, SLOWEST)
    .map(({ ask, sort, waited }) => ({
      label: sort.label,
      title: firstLine(ask.title) ?? ask.title,
      goal: issueSubtreeNumber(ask.originRef),
      raisedAt: ask.openedAt,
      waitedMs: waited,
      open: ask.open,
      clues: cluesOf(ask, asks),
    }));

  return { kinds, slowest };
}

interface Counted {
  ask: AskRecord;
  sort: { key: string; label: string };
  settled: boolean;
  openNow: boolean;
  waited: number;
}
