import type { CycleTiming, PulsePassOutcome, PulsePassReading, PulseReading } from '../types.js';
import { PULSE_PIPELINE } from './pulseDesks.js';

// → docs/spec/21-pulse.md

interface PassRecord {
  outcome: PulsePassOutcome;
  lastRanAt: number | null;
  lastMs: number | null;
}

export class PulseLedger {
  private readonly records = new Map<string, PassRecord>();

  constructor(readonly now: () => number = Date.now) {}

  due(id: string, everyMs: number | undefined): boolean {
    if (everyMs === undefined) return true;
    const ranAt = this.records.get(id)?.lastRanAt ?? null;
    return ranAt === null || this.now() - ranAt >= everyMs;
  }

  ran(id: string, startedAt: number): void {
    const now = this.now();
    this.records.set(id, { outcome: 'ran', lastRanAt: startedAt, lastMs: Math.max(0, now - startedAt) });
  }

  skipped(id: string, outcome: Exclude<PulsePassOutcome, 'ran'>): void {
    const held = this.records.get(id);
    this.records.set(id, { outcome, lastRanAt: held?.lastRanAt ?? null, lastMs: held?.lastMs ?? null });
  }

  reading(lastCycle: CycleTiming | null): PulseReading {
    return { lastCycle, passes: PULSE_PIPELINE.map((entry) => this.passReading(entry)) };
  }

  private passReading(entry: (typeof PULSE_PIPELINE)[number]): PulsePassReading {
    const record = this.records.get(entry.id);
    const ranAt = record?.lastRanAt ?? null;
    const everyMs = entry.every ?? null;
    return {
      id: entry.id,
      phase: entry.phase,
      everyMs,
      pacesItself: entry.pacesItself === true,
      readWorld: entry.readWorld,
      outcome: record?.outcome ?? null,
      lastRanAt: ranAt === null ? null : new Date(ranAt).toISOString(),
      lastMs: record?.lastMs ?? null,
      nextDueAt: everyMs === null || ranAt === null ? null : new Date(ranAt + everyMs).toISOString(),
    };
  }
}
