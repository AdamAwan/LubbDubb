import type { Vitals } from '../types.js';
import { clippedMs, within } from './agentTime.js';
import { action, line, type Detected, type Draft } from './findingParts.js';
import { duration, type FindingsInput } from './findings.js';
import type { Merge } from './insightsVitals.js';

// → docs/spec/25-insights.md#shipped-and-checked

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** How long after it arrives (or merges, with no environments) a shipped goal has to show a reading. */
const GRACE_MS = 48 * HOUR;
const LOOKBACK_MS = 14 * DAY;
const WORSE_BY = 0.25;
const NAMED = 3;

/** What says a shipped goal was checked: when each goal arrived, and when each reading was recorded. */
export interface ProofFacts {
  /** Whether any goal has ever had a proof plan; without one, nothing here is counted. */
  inUse: boolean;
  arrivals: readonly { goal: number; at: number }[];
  evidence: readonly { goal: number; at: number }[];
}

interface Shipped {
  goal: number;
  mergedAt: number;
  /** When its grace ends: its first arrival after the merge, or the merge, plus the grace. */
  dueAt: number;
  checked: boolean;
}

/** The goals first merged in `(from, to]`, each with when its reading fell due and whether one came after its merge, as of `to`. */
function shippedIn(merges: readonly Merge[], proof: ProofFacts, from: number, to: number): Shipped[] {
  const first = new Map<number, number>();
  for (const m of merges)
    if (m.goal !== null && m.at <= to) first.set(m.goal, Math.min(first.get(m.goal) ?? m.at, m.at));
  const out: Shipped[] = [];
  for (const [goal, mergedAt] of first) {
    if (!within(mergedAt, from, to)) continue;
    const arrived = proof.arrivals
      .filter((a) => a.goal === goal && a.at >= mergedAt && a.at <= to)
      .reduce<number | null>((n, a) => (n === null || a.at < n ? a.at : n), null);
    const checked = proof.evidence.some((e) => e.goal === goal && e.at > mergedAt && e.at <= to);
    out.push({ goal, mergedAt, dueAt: (arrived ?? mergedAt) + GRACE_MS, checked });
  }
  return out.sort((a, b) => a.mergedAt - b.mergedAt || a.goal - b.goal);
}

function due(shipped: readonly Shipped[], at: number): Shipped[] {
  return shipped.filter((s) => s.checked || s.dueAt <= at);
}

function share(shipped: readonly Shipped[]): number | null {
  return shipped.length === 0 ? null : shipped.filter((s) => s.checked).length / shipped.length;
}

/** Of the goals shipped in the window and past their grace, the share with a reading after the merge, against the week before. */
export function shippedCheckedVital(
  merges: readonly Merge[],
  proof: ProofFacts,
  window: { from: number; to: number },
  before: { from: number; to: number },
): Vitals['shippedChecked'] {
  if (!proof.inUse) return { now: null, before: null, worse: false, checked: 0, due: 0 };
  const now = due(shippedIn(merges, proof, window.from, window.to), window.to);
  const prior = due(shippedIn(merges, proof, before.from, before.to), before.to);
  const shareNow = share(now);
  const shareBefore = share(prior);
  return {
    now: shareNow,
    before: shareBefore,
    worse: shareNow !== null && shareBefore !== null && shareNow < shareBefore * (1 - WORSE_BY),
    checked: now.filter((s) => s.checked).length,
    due: now.length,
  };
}

/** The goals merged in the last fortnight, past their grace, with no reading since the merge. */
function unchecked(input: FindingsInput): Shipped[] {
  const to = input.window.to;
  return due(shippedIn(input.merges, input.proof, to - LOOKBACK_MS, to), to).filter((s) => !s.checked);
}

/** Shipped goals with nothing to show they work: no test or watch reading since their merge, past their grace. */
export function shippedUnchecked(input: FindingsInput): Detected {
  if (!input.proof.inUse) return { counted: false, found: [] };
  const to = input.window.to;
  const shipped = due(shippedIn(input.merges, input.proof, to - LOOKBACK_MS, to), to);
  if (shipped.length === 0) return { counted: false, found: [] };
  const missing = shipped.filter((s) => !s.checked);
  if (missing.length === 0) return { counted: true, found: [] };
  const goals = missing.map((s) => s.goal);
  const n = missing.length;
  let agentMs = 0;
  for (const s of input.stretches)
    if (s.goal !== null && goals.includes(s.goal)) agentMs += clippedMs(s, input.window.from, to);
  const oldest = Math.max(...missing.map((s) => to - s.dueAt));
  const finding: Draft = {
    subject: 'shipped:unchecked',
    goal: null,
    lines: [
      line(
        'shipped_unchecked',
        `${n} shipped ${n === 1 ? 'goal has' : 'goals have'} nothing to show ${n === 1 ? 'it works' : 'they work'}.`,
        `No test or watch reading since the merge: ${goals.map((g) => `#${g}`).join(', ')}. ` +
          `The longest has been due ${duration(oldest)}.`,
        goals,
      ),
    ],
    cost: { agentMs, costUsd: null, kind: 'agent', note: `${n} unchecked` },
    actions: missing.slice(0, NAMED).map((s) => action('proof', 'Open its Validate pane', { goal: s.goal })),
  };
  return { counted: true, found: [finding] };
}

/** How many shipped goals stood unchecked at the window's end: a before-and-after's count. */
export function uncheckedCount(input: FindingsInput): number {
  return input.proof.inUse ? unchecked(input).length : 0;
}
