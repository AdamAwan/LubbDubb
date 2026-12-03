import type { PlaceKey, UsageArrival, UsageSubject, UsageVerb } from '../usage/events.js';

export interface ErrorLogEntry {
  id: string;
  source: 'cycle' | 'provider' | 'agent' | 'server' | 'boot' | 'runtime';
  message: string;
  detail: string | null;
  createdAt: string;
}

export type ErrorLogInput = Omit<ErrorLogEntry, 'id' | 'createdAt' | 'detail'> & { detail?: string | null };

/**
 * The fleet has work it could start and room to start it, and has started nothing for
 * `fleetStallCycles` pulses running. → docs/spec/04-harness-cycle.md#when-the-fleet-stops-dispatching
 */
export interface FleetStall {
  since: string;
  cycles: number;
  candidates: string[];
  refusal: string | null;
}

/** One window of event-loop delay, in milliseconds. → docs/spec/18-observability.md#the-runtime-watch */
export interface EventLoopWindow {
  at: string;
  windowMs: number;
  meanMs: number;
  p50Ms: number;
  p99Ms: number;
  maxMs: number;
}

export interface SlowRead {
  sql: string;
  count: number;
  maxMs: number;
  lastAt: string;
}

/** One timed step of a cycle. → docs/spec/18-observability.md#where-the-time-goes */
export interface CycleStepTiming {
  phase: string;
  step: string;
  ms: number;
}

export interface CycleTiming {
  cycleId: string;
  source: string;
  at: string;
  totalMs: number;
  /** Every step in the order it ran: the provider read, the pulse passes, the dispatch decision and the execution. */
  steps: CycleStepTiming[];
}

/**
 * What became of one pulse pass on the cycle that last met it. `notDue`: its cadence had not come
 * round. `noRead`: it needs a fresh read and this cycle made none. `off`: the desk it drives is not
 * built on this deployment. → docs/spec/23-pulse.md#what-each-pass-did
 */
export type PulsePassOutcome = 'ran' | 'notDue' | 'noRead' | 'off';

export interface PulsePassReading {
  id: string;
  phase: string;
  /** Its cadence; null runs on every cycle. */
  everyMs: number | null;
  /** The desk keeps its own clock inside a pass that runs every cycle. */
  pacesItself: boolean;
  readWorld: boolean;
  /** Null until a cycle has reached it. */
  outcome: PulsePassOutcome | null;
  lastRanAt: string | null;
  lastMs: number | null;
  /** When a pass with a cadence is next due; null for one without, or one never run. */
  nextDueAt: string | null;
}

export interface PulseReading {
  lastCycle: CycleTiming | null;
  passes: PulsePassReading[];
}

export type StateBuildKind = 'whole' | 'sections';

/** How long `/api/state` took to build, over the last few requests of one kind. */
export interface StateBuildTimings {
  samples: number;
  lastMs: number;
  maxMs: number;
  p95Ms: number;
}

export interface RuntimeHealthReading {
  /** Null until the first window closes. */
  eventLoop: EventLoopWindow | null;
  /** Statements that have crossed the slow-read threshold since boot, most recent first. */
  slowReads: SlowRead[];
  /** Null until a cycle has run. */
  lastCycle: CycleTiming | null;
  /** The last cycle that read the world; null until one has. A `local` or coalesced cycle never replaces it. */
  lastWorldCycle: CycleTiming | null;
  /** The slowest steps of `lastWorldCycle`, or of `lastCycle` before any cycle has read the world. */
  slowestSteps: CycleStepTiming[];
  /** Whole snapshots and sectional builds, timed apart; each null until one has been asked for. */
  stateBuilds: { whole: StateBuildTimings | null; sections: StateBuildTimings | null };
}

export type McpChannel = 'fleet' | 'desktop';

export interface McpCall {
  id: string;
  channel: McpChannel;
  tool: string;
  agentId: string | null;
  taskId: string | null;
  originRef: string | null;
  ok: boolean;
  error: string | null;
  durationMs: number;
  args: string | null;
  argsBytes: number;
  argsDropped: boolean;
  createdAt: string;
}

export type ApiErrorKind = 'safeguards' | 'other';

export interface ApiErrorReading {
  kind: ApiErrorKind;
  code: string | null;
  message: string;
}

export interface ApiErrorEvent extends ApiErrorReading {
  id: string;
  agentId: string;
  taskId: string;
  originRef: string | null;
  model: string | null;
  createdAt: string;
}

export interface McpCallInput {
  channel: McpChannel;
  tool: string;
  agentId: string | null;
  taskId: string | null;
  originRef: string | null;
  ok: boolean;
  error: string | null;
  durationMs: number;
  args: Record<string, unknown>;
}

export interface SurfaceReach {
  subject: UsageSubject;
  verb: UsageVerb;
  place: PlaceKey;
  at: string;
  arrival: UsageArrival;
}

export type SurfaceReachInput = Omit<SurfaceReach, 'at'>;
