import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import type { ErrorRecorder } from './errorLog.js';
import type { ReadObserver } from './store/context.js';
import type {
  CycleStepTiming,
  CycleTiming,
  EventLoopWindow,
  RuntimeHealthReading,
  SlowRead,
  StateBuildKind,
  StateBuildTimings,
} from './types.js';

// → docs/spec/18-observability.md#the-runtime-watch

/** The part of `perf_hooks`' `IntervalHistogram` the watch reads. Values are nanoseconds. */
export interface LoopDelaySampler {
  enable(): unknown;
  disable(): unknown;
  reset(): void;
  percentile(p: number): number;
  readonly mean: number;
  readonly max: number;
}

export const RUNTIME_THRESHOLDS = {
  windowMs: 30_000,
  lagP99Ms: 1_000,
  stallMs: 5_000,
  slowReadMs: 250,
  namedWorkMs: 250,
  quietMs: 15 * 60_000,
  keptSlowReads: 20,
  keptStateBuilds: 50,
  slowestSteps: 5,
} as const;

const NS_PER_MS = 1e6;

/** Times one named part of a state build; a build's slowest part is named beside it. */
export type PartTimer = <T>(part: string, work: () => T) => T;

interface TimedWork {
  what: string;
  ms: number;
  part: { name: string; ms: number } | null;
}

/** Tallies store reads over the threshold; built before the store, drained by the watch. */
export class SlowReadTally implements ReadObserver {
  private pending = new Map<string, { count: number; maxMs: number }>();

  constructor(readonly now: () => number = performance.now.bind(performance)) {}

  read(sql: string, ms: number): void {
    if (ms < RUNTIME_THRESHOLDS.slowReadMs) return;
    const key = statementKey(sql);
    const held = this.pending.get(key);
    if (held === undefined) this.pending.set(key, { count: 1, maxMs: ms });
    else {
      held.count += 1;
      held.maxMs = Math.max(held.maxMs, ms);
    }
  }

  drain(): Map<string, { count: number; maxMs: number }> {
    const out = this.pending;
    this.pending = new Map();
    return out;
  }
}

// → docs/spec/18-observability.md#where-the-time-goes
export class TimingLedger {
  private lastCycle: CycleTiming | null = null;
  private lastWorldCycle: CycleTiming | null = null;
  private readonly stateBuilds: Record<StateBuildKind, number[]> = { whole: [], sections: [] };
  private longestWork: TimedWork | null = null;

  constructor(readonly now: () => number = performance.now.bind(performance)) {}

  recordCycle(timing: CycleTiming): void {
    this.lastCycle = timing;
    if (timing.steps.some((s) => s.phase === 'read' && s.step === 'world')) this.lastWorldCycle = timing;
  }

  timeStateBuild<T>(kind: StateBuildKind, build: (part: PartTimer) => T): T {
    const started = this.now();
    let slowest: TimedWork['part'] = null;
    const part: PartTimer = (name, work) => {
      const from = this.now();
      try {
        return work();
      } finally {
        const ms = this.now() - from;
        if (slowest === null || ms > slowest.ms) slowest = { name, ms: round(ms) };
      }
    };
    try {
      return build(part);
    } finally {
      this.noteStateBuild(kind, this.now() - started, slowest);
    }
  }

  timeWork<T>(what: string, work: () => T): T {
    const started = this.now();
    try {
      return work();
    } finally {
      this.noteWork(what, this.now() - started);
    }
  }

  drainLongestWork(): TimedWork | null {
    const out = this.longestWork;
    this.longestWork = null;
    return out;
  }

  private noteStateBuild(kind: StateBuildKind, ms: number, part: TimedWork['part']): void {
    const window = this.stateBuilds[kind];
    window.push(round(ms));
    if (window.length > RUNTIME_THRESHOLDS.keptStateBuilds) window.shift();
    this.noteWork(`state build (${kind})`, ms, part);
  }

  private noteWork(what: string, ms: number, part: TimedWork['part'] = null): void {
    if (this.longestWork === null || ms > this.longestWork.ms) this.longestWork = { what, ms: round(ms), part };
  }

  reading(): Pick<RuntimeHealthReading, 'lastCycle' | 'lastWorldCycle' | 'slowestSteps' | 'stateBuilds'> {
    return {
      lastCycle: this.lastCycle,
      lastWorldCycle: this.lastWorldCycle,
      slowestSteps: slowest((this.lastWorldCycle ?? this.lastCycle)?.steps ?? []),
      stateBuilds: {
        whole: stateBuildReading(this.stateBuilds.whole),
        sections: stateBuildReading(this.stateBuilds.sections),
      },
    };
  }
}

function stateBuildReading(window: readonly number[]): StateBuildTimings | null {
  const lastMs = window.at(-1);
  if (lastMs === undefined) return null;
  const sorted = [...window].sort((a, b) => a - b);
  return {
    samples: sorted.length,
    lastMs,
    maxMs: sorted[sorted.length - 1]!,
    p95Ms: sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)]!,
  };
}

function slowest(steps: readonly CycleStepTiming[]): CycleStepTiming[] {
  return [...steps].sort((a, b) => b.ms - a.ms).slice(0, RUNTIME_THRESHOLDS.slowestSteps);
}

export class CycleStopwatch {
  private readonly startedAt: number;
  private readonly steps: CycleStepTiming[] = [];
  private open: { phase: string; step: string; at: number } | null = null;

  constructor(
    private readonly ledger: TimingLedger,
    private readonly cycleId: string,
    private readonly source: string,
  ) {
    this.startedAt = ledger.now();
  }

  mark(phase: string, step: string | null): void {
    const now = this.ledger.now();
    if (this.open !== null) {
      this.steps.push({ phase: this.open.phase, step: this.open.step, ms: round(now - this.open.at) });
    }
    this.open = step === null ? null : { phase, step, at: now };
  }

  finish(at: string): void {
    this.mark('', null);
    this.ledger.recordCycle({
      cycleId: this.cycleId,
      source: this.source,
      at,
      totalMs: round(this.ledger.now() - this.startedAt),
      steps: this.steps,
    });
  }
}

interface Group {
  lastRecordedAt: number;
  suppressed: number;
}

export class RuntimeHealthWatch {
  private readonly thresholds = RUNTIME_THRESHOLDS;
  private readonly sampler: LoopDelaySampler;
  private readonly clock: () => number;
  private readonly groups = new Map<string, Group>();
  private readonly slowReads = new Map<string, SlowRead>();
  private latest: EventLoopWindow | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly deps: {
      errors: ErrorRecorder;
      reads: SlowReadTally;
      timings: TimingLedger;
      sampler?: LoopDelaySampler;
      clock?: () => number;
    },
  ) {
    this.sampler = deps.sampler ?? monitorEventLoopDelay({ resolution: 20 });
    this.clock = deps.clock ?? Date.now;
  }

  get timings(): TimingLedger {
    return this.deps.timings;
  }

  start(): void {
    if (this.timer !== null) return;
    this.sampler.enable();
    this.timer = setInterval(() => this.tick(), this.thresholds.windowMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
    this.sampler.disable();
  }

  tick(): void {
    const now = this.clock();
    const window = this.closeWindow(now);
    const work = this.deps.timings.drainLongestWork();
    if (window !== null) {
      this.latest = window;
      this.judgeLag(window, now, work);
    }
    for (const [sql, { count, maxMs }] of this.deps.reads.drain()) this.judgeRead(sql, count, maxMs, now);
  }

  reading(): RuntimeHealthReading {
    return {
      eventLoop: this.latest,
      slowReads: [...this.slowReads.values()].reverse(),
      ...this.deps.timings.reading(),
    };
  }

  private closeWindow(now: number): EventLoopWindow | null {
    const s = this.sampler;
    const max = s.max;
    if (!Number.isFinite(max) || max <= 0) {
      s.reset();
      return null;
    }
    const window: EventLoopWindow = {
      at: new Date(now).toISOString(),
      windowMs: this.thresholds.windowMs,
      meanMs: ms(s.mean),
      p50Ms: ms(s.percentile(50)),
      p99Ms: ms(s.percentile(99)),
      maxMs: ms(max),
    };
    s.reset();
    return window;
  }

  private judgeLag(w: EventLoopWindow, now: number, work: TimedWork | null): void {
    const t = this.thresholds;
    if (w.p99Ms < t.lagP99Ms && w.maxMs < t.stallMs) return;
    const culprit =
      work !== null && work.ms >= t.namedWorkMs
        ? `longest timed work ${work.what} ${fmt(work.ms)} ms${work.part === null ? '' : `, slowest part ${work.part.name} ${fmt(work.part.ms)} ms`}`
        : 'no timed work ran long';
    this.recordGrouped('event-loop', now, (suppressed) => ({
      message: `the event loop was blocked: longest stall ${fmt(w.maxMs)} ms, p99 ${fmt(w.p99Ms)} ms over ${fmt(w.windowMs / 1000)} s; ${culprit}`,
      detail: [
        `mean ${fmt(w.meanMs)} ms, p50 ${fmt(w.p50Ms)} ms, p99 ${fmt(w.p99Ms)} ms, max ${fmt(w.maxMs)} ms`,
        `thresholds: p99 ≥ ${fmt(t.lagP99Ms)} ms or any stall ≥ ${fmt(t.stallMs)} ms`,
        ...suppressedLine(suppressed, 'blocked window'),
      ].join('\n'),
    }));
  }

  private judgeRead(sql: string, count: number, maxMs: number, now: number): void {
    const held = this.slowReads.get(sql);
    this.slowReads.delete(sql);
    this.slowReads.set(sql, {
      sql,
      count: (held?.count ?? 0) + count,
      maxMs: Math.max(held?.maxMs ?? 0, round(maxMs)),
      lastAt: new Date(now).toISOString(),
    });
    if (this.slowReads.size > this.thresholds.keptSlowReads) {
      const oldest = this.slowReads.keys().next().value;
      if (oldest !== undefined) this.slowReads.delete(oldest);
    }
    this.recordGrouped(`read:${sql}`, now, (suppressed) => ({
      message: `a store read took ${fmt(maxMs)} ms: ${sql}`,
      detail: [
        `${count} read${count === 1 ? '' : 's'} of this statement over ${fmt(this.thresholds.slowReadMs)} ms in the last window`,
        ...suppressedLine(suppressed, 'slow read'),
      ].join('\n'),
    }));
  }

  private recordGrouped(
    key: string,
    now: number,
    entry: (suppressed: number) => { message: string; detail: string },
  ): void {
    const group = this.groups.get(key);
    if (group !== undefined && now - group.lastRecordedAt < this.thresholds.quietMs) {
      group.suppressed += 1;
      return;
    }
    this.deps.errors.record({ source: 'runtime', ...entry(group?.suppressed ?? 0) });
    this.groups.set(key, { lastRecordedAt: now, suppressed: 0 });
  }
}

function suppressedLine(suppressed: number, what: string): string[] {
  return suppressed === 0 ? [] : [`${suppressed} more ${what}${suppressed === 1 ? '' : 's'} since the last entry`];
}

const KEY_LENGTH = 200;

function statementKey(sql: string): string {
  const flat = sql.replace(/\s+/g, ' ').trim();
  return flat.length > KEY_LENGTH ? `${flat.slice(0, KEY_LENGTH)}…` : flat;
}

function ms(ns: number): number {
  return round(ns / NS_PER_MS);
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function fmt(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}
