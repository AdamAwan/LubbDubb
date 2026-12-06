import type { AppState } from '../types.js';

// → docs/spec/23-pulse.md#in-the-cockpit

type Pulse = AppState['pulse'];
type Pass = Pulse['passes'][number];

const SHOWN = 3;

export interface PulseSummary {
  tookMs: number | null;
  readWorld: boolean;
  ran: Pass[];
  ownClock: string[];
  skipped: { notDue: number; noRead: number; off: number };
  nextDue: { id: string; inMs: number }[];
  slowestStep: { name: string; ms: number } | null;
}

export function summarisePulse(pulse: Pulse, now: number): PulseSummary {
  const ran = pulse.passes
    .filter((p) => p.outcome === 'ran' && !p.pacesItself)
    .sort((a, b) => (b.lastMs ?? 0) - (a.lastMs ?? 0));
  const ownClock = pulse.passes.filter((p) => p.pacesItself && p.outcome === 'ran').map((p) => p.id);
  const count = (outcome: Pass['outcome']): number => pulse.passes.filter((p) => p.outcome === outcome).length;
  const nextDue = pulse.passes
    .filter((p): p is Pass & { nextDueAt: string } => p.nextDueAt !== null)
    .map((p) => ({ id: p.id, inMs: Math.max(0, Date.parse(p.nextDueAt) - now) }))
    .sort((a, b) => a.inMs - b.inMs)
    .slice(0, SHOWN);
  const steps = pulse.lastCycle?.steps ?? [];
  const slowest = steps.reduce<(typeof steps)[number] | null>((m, s) => (m === null || s.ms > m.ms ? s : m), null);
  return {
    tookMs: pulse.lastCycle?.totalMs ?? null,
    readWorld: steps.some((s) => s.phase === 'read' && s.step === 'world'),
    ran,
    ownClock,
    skipped: { notDue: count('notDue'), noRead: count('noRead'), off: count('off') },
    nextDue,
    slowestStep: slowest === null ? null : { name: slowest.step, ms: slowest.ms },
  };
}

export function shortDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m`;
  return `${Math.round(ms / 3_600_000)}h`;
}
