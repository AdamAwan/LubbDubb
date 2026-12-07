import type {
  GoalTimeTrendPoint,
  SpreadVerdict,
  StackPoint,
  Trend,
  TrendPoint,
  TrendVerdict,
  Trends,
} from '../types.js';
import { clippedMs, median, within, type Stretch } from './agentTime.js';
import { effortByKind, type KindInput } from './insightsEffort.js';
import { cleanShare, countWindow, goalTimeBand, type Counting } from './insightsVitals.js';

// → docs/spec/25-insights.md#trends

export const WEEK_MS = 7 * 24 * 3_600_000;
export const TREND_WEEKS = 12;
const SIDE = 4;
const STEADY_BELOW = 0.15;
const TOO_FEW = 3;

export interface ReviewThread {
  agentId: string;
  answeredAt: number;
  /** `<label> · person|bot`, or `area: <area> · person|bot` for a thread with no label. */
  part: string;
}

export interface TrendsInput {
  counting: Counting;
  kinds: KindInput;
  threads: readonly ReviewThread[];
  now: number;
  /** When `agent_spans` and `send_backs` began; a send-back count before it is not drawn. */
  recordsSince: number | null;
}

const REVIEW_ORIGIN = /^pr:\d+:comments(?::|$)/;

function weekStarts(now: number): number[] {
  return Array.from({ length: TREND_WEEKS }, (_, i) => now - (TREND_WEEKS - i) * WEEK_MS);
}

/** Median of the last four counted points against the four before. */
export function verdictOf(points: readonly (number | null)[], lowerIsBetter: boolean): TrendVerdict {
  const sides = lastTwoSides(points);
  if (sides === null) return 'too_early';
  const [before, after] = sides.map((side) => median(side) ?? 0) as [number, number];
  const change = relativeChange(before, after);
  if (Math.abs(change) < STEADY_BELOW) return 'steady';
  return change < 0 === lowerIsBetter ? 'better' : 'worse';
}

function spreadOf(points: readonly GoalTimeTrendPoint[]): SpreadVerdict {
  const widths = points.map((p) =>
    p.value === null || p.p25 === null || p.p75 === null || p.value === 0 ? null : (p.p75 - p.p25) / p.value,
  );
  const sides = lastTwoSides(widths);
  if (sides === null) return 'too_early';
  const [before, after] = sides.map((side) => median(side) ?? 0) as [number, number];
  const change = relativeChange(before, after);
  if (Math.abs(change) < STEADY_BELOW) return 'steady';
  return change < 0 ? 'converging' : 'spreading';
}

function lastTwoSides(points: readonly (number | null)[]): [number[], number[]] | null {
  const tail = points.slice(-2 * SIDE);
  if (tail.length < 2 * SIDE) return null;
  const before = tail.slice(0, SIDE).filter((v): v is number => v !== null);
  const after = tail.slice(SIDE).filter((v): v is number => v !== null);
  return before.length < SIDE || after.length < SIDE ? null : [before, after];
}

function relativeChange(before: number, after: number): number {
  if (before === 0) return after === 0 ? 0 : after > 0 ? Infinity : -Infinity;
  return (after - before) / Math.abs(before);
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

export function buildTrends(input: TrendsInput): Trends {
  const { counting, now } = input;
  const weeks = weekStarts(now);
  const since = input.recordsSince !== null && input.recordsSince > (weeks[0] ?? now) ? input.recordsSince : null;
  const counts = weeks.map((w) => countWindow(counting, w, w + WEEK_MS));

  const goalPoints = weeks.map((w, i): GoalTimeTrendPoint => {
    const c = counts[i]!;
    const band = goalTimeBand(c);
    const enough = c.shipped.length >= TOO_FEW;
    return {
      weekStart: iso(w),
      value: enough ? band.median : null,
      p25: enough ? band.p25 : null,
      p75: enough ? band.p75 : null,
      costUsd: enough ? band.costUsd : null,
      count: c.shipped.length,
    };
  });

  const cleanPoints = weeks.map((w, i): TrendPoint => {
    const c = counts[i]!;
    const counted = c.shipped.length >= TOO_FEW && (since === null || w >= since);
    return { weekStart: iso(w), value: counted ? cleanShare(c) : null, count: c.shipped.length };
  });

  const waitPoints = weeks.map((w, i): TrendPoint => {
    const c = counts[i]!;
    return { weekStart: iso(w), value: c.waits.length >= TOO_FEW ? median(c.waits) : null, count: c.waits.length };
  });

  const review = reviewTrend(input, weeks);
  const kindStacks = weeks.map((w): StackPoint => {
    const kinds = effortByKind(input.kinds, w, w + WEEK_MS);
    const total = kinds.reduce((n, k) => n + k.agentMs, 0);
    return {
      weekStart: iso(w),
      parts: Object.fromEntries(kinds.map((k) => [k.kind, total === 0 ? 0 : k.agentMs / total])),
    };
  });
  const reworkShares = weeks.map((w, i) => {
    const kinds = effortByKind(input.kinds, w, w + WEEK_MS);
    return kinds.some((k) => k.agentMs > 0) ? (kindStacks[i]!.parts['rework'] ?? 0) : null;
  });

  const sinceIso = since === null ? null : iso(since);
  return {
    agentMsPerShippedGoal: {
      verdict: verdictOf(
        goalPoints.map((p) => p.value),
        true,
      ),
      spread: spreadOf(goalPoints),
      since: sinceIso,
      points: goalPoints,
    },
    mergedClean: trend(cleanPoints, false, sinceIso),
    askWaitMs: trend(waitPoints, true, null),
    reviewComments: {
      ...trend(review.points, true, sinceIso),
      stacks: review.stacks,
      threadsPerMerge: review.perMerge,
    },
    effortByKind: { verdict: verdictOf(reworkShares, true), stacks: kindStacks },
  };
}

function trend(points: TrendPoint[], lowerIsBetter: boolean, since: string | null): Trend {
  return {
    verdict: verdictOf(
      points.map((p) => p.value),
      lowerIsBetter,
    ),
    since,
    points,
  };
}

function reviewTrend(
  input: TrendsInput,
  weeks: readonly number[],
): { points: TrendPoint[]; stacks: StackPoint[]; perMerge: TrendPoint[] } {
  const partsOf = new Map<string, string[]>();
  for (const t of input.threads) partsOf.set(t.agentId, [...(partsOf.get(t.agentId) ?? []), t.part]);
  const reviewStretches = input.counting.stretches.filter(
    (s: Stretch) => s.originRef !== null && REVIEW_ORIGIN.test(s.originRef),
  );

  const points: TrendPoint[] = [];
  const stacks: StackPoint[] = [];
  const perMerge: TrendPoint[] = [];
  for (const w of weeks) {
    const end = w + WEEK_MS;
    const parts: Record<string, number> = {};
    let total = 0;
    for (const s of reviewStretches) {
      const ms = clippedMs(s, w, end);
      if (ms === 0) continue;
      total += ms;
      const mine = partsOf.get(s.agentId) ?? [UNLABELLED];
      for (const part of mine) parts[part] = (parts[part] ?? 0) + ms / mine.length;
    }
    const threads = input.threads.filter((t) => within(t.answeredAt, w, end)).length;
    const merges = new Set(input.counting.merges.filter((m) => within(m.at, w, end)).map((m) => m.pr)).size;
    points.push({ weekStart: iso(w), value: total, count: threads });
    stacks.push({ weekStart: iso(w), parts });
    perMerge.push({ weekStart: iso(w), value: merges === 0 ? null : threads / merges, count: merges });
  }
  return { points, stacks, perMerge };
}

const UNLABELLED = 'unlabelled';
