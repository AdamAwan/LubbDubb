import type { SendBack, UsageEvent, Vital, Vitals } from '../types.js';
import type { AllowanceProjection } from './allowanceRunway.js';
import { waitedMs, type AskRecord } from './askRecords.js';
import { clippedMs, median, quantile, within, type Stretch } from './agentTime.js';
import { roundUsd } from './issueSpend.js';
import { shippedCheckedVital, type ProofFacts } from './shippedChecked.js';

// → docs/spec/25-insights.md#vitals

const WORSE_BY = 0.25;

export interface Merge {
  pr: number;
  goal: number | null;
  at: number;
}

export interface Counting {
  stretches: readonly Stretch[];
  events: readonly UsageEvent[];
  goalOfAgent: ReadonlyMap<string, number | null>;
  merges: readonly Merge[];
  sendBacks: readonly SendBack[];
  asks: readonly AskRecord[];
}

interface ShippedGoal {
  goal: number;
  agentMs: number;
  costUsd: number;
  clean: boolean;
}

export interface WindowCount {
  shipped: ShippedGoal[];
  waits: number[];
}

export function firstSendBacks(sendBacks: readonly SendBack[]): Map<number, number> {
  const first = new Map<number, number>();
  for (const s of sendBacks) {
    const at = Date.parse(s.at);
    if (Number.isNaN(at)) continue;
    const seen = first.get(s.goal);
    if (seen === undefined || at < seen) first.set(s.goal, at);
  }
  return first;
}

export function countWindow(c: Counting, from: number, to: number): WindowCount {
  const goals = new Set<number>();
  for (const m of c.merges) if (m.goal !== null && within(m.at, from, to)) goals.add(m.goal);
  const shipped = [...goals].map((goal): ShippedGoal => {
    let agentMs = 0;
    for (const s of c.stretches) if (s.goal === goal) agentMs += clippedMs(s, -Infinity, to);
    let costUsd = 0;
    for (const e of c.events)
      if (c.goalOfAgent.get(e.agentId) === goal && Date.parse(e.at) <= to) costUsd = roundUsd(costUsd + e.costUsd);
    const clean = !c.sendBacks.some((s) => s.goal === goal && Date.parse(s.at) <= to);
    return { goal, agentMs, costUsd, clean };
  });
  const waits: number[] = [];
  for (const ask of c.asks) {
    if (ask.settledAt === null) continue;
    const settled = Date.parse(ask.settledAt);
    if (within(settled, from, to)) waits.push(waitedMs(ask, settled));
  }
  return { shipped: shipped.sort((a, b) => a.goal - b.goal), waits };
}

export function cleanShare(count: WindowCount): number | null {
  if (count.shipped.length === 0) return null;
  return count.shipped.filter((g) => g.clean).length / count.shipped.length;
}

export function goalTimeBand(count: WindowCount): {
  median: number | null;
  p25: number | null;
  p75: number | null;
  costUsd: number | null;
} {
  const times = count.shipped.map((g) => g.agentMs);
  const cost = median(count.shipped.map((g) => g.costUsd));
  return {
    median: median(times),
    p25: quantile(times, 0.25),
    p75: quantile(times, 0.75),
    costUsd: cost === null ? null : roundUsd(cost),
  };
}

function worseIfHigher(now: number | null, before: number | null): boolean {
  return now !== null && before !== null && now > before * (1 + WORSE_BY);
}

function worseIfLower(now: number | null, before: number | null): boolean {
  return now !== null && before !== null && now < before * (1 - WORSE_BY);
}

function vital<T>(now: T | null, before: T | null, worse: boolean): Vital<T> {
  return { now, before, worse };
}

export interface VitalsInput {
  counting: Counting;
  window: { from: number; to: number };
  before: { from: number; to: number };
  allowance: { now: AllowanceProjection | null; before: AllowanceProjection | null };
  proof: ProofFacts;
}

export function buildVitals(input: VitalsInput): Vitals {
  const { counting, window, before } = input;
  const now = countWindow(counting, window.from, window.to);
  const prior = countWindow(counting, before.from, before.to);

  const waitNow = median(now.waits);
  const waitBefore = median(prior.waits);
  const open = counting.asks.filter((a) => a.open && Date.parse(a.openedAt) <= window.to);
  const oldestOpenMs = open.length === 0 ? null : Math.max(...open.map((a) => waitedMs(a, window.to)));

  const cleanNow = cleanShare(now);
  const cleanBefore = cleanShare(prior);

  const bandNow = goalTimeBand(now);
  const bandBefore = goalTimeBand(prior);

  return {
    askWaitMs: {
      ...vital(waitNow, waitBefore, worseIfHigher(waitNow, waitBefore)),
      oldestOpenMs,
      answered: now.waits.length,
    },
    allowanceRunsOut: allowanceVital(input.allowance.now, input.allowance.before, window.to, before.to),
    mergedClean: {
      ...vital(cleanNow, cleanBefore, worseIfLower(cleanNow, cleanBefore)),
      clean: now.shipped.filter((g) => g.clean).length,
      merged: now.shipped.length,
    },
    agentMsPerShippedGoal: {
      ...vital(bandNow.median, bandBefore.median, worseIfHigher(bandNow.median, bandBefore.median)),
      costUsd: bandNow.costUsd,
      shipped: now.shipped.length,
    },
    shippedChecked: shippedCheckedVital(counting.merges, input.proof, window, before),
  };
}

function allowanceVital(
  now: AllowanceProjection | null,
  before: AllowanceProjection | null,
  nowMs: number,
  beforeMs: number,
): Vitals['allowanceRunsOut'] {
  const runway = (p: AllowanceProjection | null, at: number): number | null =>
    p?.exhaustsAt == null ? null : Date.parse(p.exhaustsAt) - at;
  const runwayNow = runway(now, nowMs);
  const runwayBefore = runway(before, beforeMs);
  const worse = now?.beforeReset === true && (before?.beforeReset !== true || worseIfLower(runwayNow, runwayBefore));
  return {
    now: now?.exhaustsAt ?? null,
    before: before?.exhaustsAt ?? null,
    worse,
    resetsAt: now?.resetsAt ?? null,
    beforeReset: now?.beforeReset ?? null,
  };
}
