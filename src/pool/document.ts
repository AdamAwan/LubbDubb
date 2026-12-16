import { createHash } from 'node:crypto';
import { isThroughputMeasure } from '../insights/throughputMeasures.js';
import { CAUSES_BY_KIND } from '../remedies/remedies.js';
import { LESSON_FIXES } from '../lessons/fixes.js';
import { isAskSortKey } from '../insights/askRecords.js';
import type {
  LessonPeriod,
  PoolClockDocument,
  PoolClockKind,
  PoolDigestDocument,
  PoolDocument,
  PoolLessonRow,
  PoolWeek,
  PoolWeekAsk,
  PoolWeekSupervisor,
  RemedyKind,
  SupervisorLevel,
} from '../types.js';

// → docs/spec/pool.md

export const POOL_SCHEMA_VERSION = 2;

export const POOL_CLOCK_KINDS: readonly PoolClockKind[] = ['digest'];

export const POOL_STALE_DAYS = 7;

export function poolStaleBefore(now: string): string {
  return new Date(new Date(now).getTime() - POOL_STALE_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

export function serialisePoolDocument(document: PoolDocument): string {
  return `${JSON.stringify(document, stableKeys(document), 2)}\n`;
}

export function poolContentHash(document: PoolDocument): string {
  const { publishedAt: _publishedAt, ...content } = document;
  return createHash('sha256')
    .update(JSON.stringify(content, stableKeys(content)))
    .digest('hex');
}

interface PoolVersionSkip {
  ok: false;
  version: number;
  fleetId: string | null;
  project: string | null;
}

type PoolParse =
  | { ok: true; document: PoolClockDocument }
  | (PoolVersionSkip & { reason: 'ahead' })
  | (PoolVersionSkip & { reason: 'behind' })
  | { ok: false; reason: 'malformed'; detail: string }
  | { ok: false; reason: 'mismatched-fleet'; detail: string };

export function parsePoolDocument(text: string, expectFleetId?: string): PoolParse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { ok: false, reason: 'malformed', detail: (error as Error).message };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: 'malformed', detail: 'a pool document must be a JSON object' };
  }
  const raw = parsed as Record<string, unknown>;
  const version = typeof raw.pool === 'number' ? raw.pool : null;
  if (version === null) return { ok: false, reason: 'malformed', detail: 'no "pool" schema version on the envelope' };
  const fleetId = typeof raw.fleetId === 'string' ? raw.fleetId : null;
  const skip = versionSkip(raw, version, fleetId);
  if (skip !== null) return skip;
  const kind = raw.kind;
  if (kind !== 'digest') {
    return { ok: false, reason: 'malformed', detail: `unknown document kind ${JSON.stringify(kind)}` };
  }
  if (fleetId === null) return { ok: false, reason: 'malformed', detail: 'no "fleetId" in the body' };
  if (expectFleetId !== undefined && expectFleetId !== fleetId) {
    return {
      ok: false,
      reason: 'mismatched-fleet',
      detail: `a document addressed to ${expectFleetId} names ${fleetId} in its body`,
    };
  }
  return readDigest(raw);
}

/** A document on another schema than this build's: listed, never read. A version inside the body would let one early adopter empty the pool. */
function versionSkip(raw: Record<string, unknown>, version: number, fleetId: string | null): PoolParse | null {
  if (version === POOL_SCHEMA_VERSION) return null;
  const project = typeof raw.project === 'string' && raw.project !== '' ? raw.project : null;
  return version > POOL_SCHEMA_VERSION
    ? { ok: false, reason: 'ahead', version, fleetId, project }
    : { ok: false, reason: 'behind', version, fleetId, project };
}

function readDigest(raw: Record<string, unknown>): PoolParse {
  if (typeof raw.project !== 'string' || raw.project === '') {
    return { ok: false, reason: 'malformed', detail: 'no "project" in the body' };
  }
  if (typeof raw.publishedAt !== 'string') {
    return { ok: false, reason: 'malformed', detail: 'no "publishedAt" in the body' };
  }
  const publishedAt = new Date(raw.publishedAt);
  if (Number.isNaN(publishedAt.getTime())) {
    return { ok: false, reason: 'malformed', detail: `"publishedAt" is not a timestamp: ${raw.publishedAt}` };
  }
  const document: PoolDigestDocument = {
    ...(raw as unknown as PoolDigestDocument),
    kind: 'digest',
    publishedAt: publishedAt.toISOString(),
    byPhase: readRows(raw.byPhase),
    byCause: readRows(raw.byCause),
    byCheck: readRows(raw.byCheck),
    unaccounted: readRows(raw.unaccounted),
    unmeasured: readRows(raw.unmeasured),
    byUsage: readRows(raw.byUsage),
    byThroughput: readRows(raw.byThroughput),
    poolableThroughput: readMeasures(raw.poolableThroughput),
    byFault: readRows(raw.byFault),
    byChoice: readRows(raw.byChoice),
    byRule: readRows(raw.byRule),
    byVersion: readRows(raw.byVersion),
    lessons: readLessons(raw.lessons),
    week: readPoolWeek(raw.week),
  };
  return { ok: true, document };
}

const SUPERVISOR_LEVELS: readonly SupervisorLevel[] = ['goal', 'feature', 'module', 'fleet'];

/* Rebuilt field by field, like a lesson: an ask kind this build does not know, or a
   level it has no word for, is dropped rather than mirrored under a name nothing
   can label. → docs/spec/pool.md#the-week */
export function readPoolWeek(raw: unknown): PoolWeek | null {
  if (!isRecord(raw) || !isRecord(raw.vitals)) return null;
  const to = readTimestamp(raw.to);
  if (to === null) return null;
  const v = raw.vitals;
  return {
    to,
    vitals: {
      askWaitMs: durationOf(v.askWaitMs),
      asksSettled: countOf(v.asksSettled),
      merged: countOf(v.merged),
      mergedClean: countOf(v.mergedClean),
      agentMsPerShippedGoal: durationOf(v.agentMsPerShippedGoal),
      costPerShippedGoalUsd: usdOf(v.costPerShippedGoalUsd),
      due: countOf(v.due),
      checked: countOf(v.checked),
      runsOutBeforeReset: typeof v.runsOutBeforeReset === 'boolean' ? v.runsOutBeforeReset : null,
    },
    asks: (Array.isArray(raw.asks) ? raw.asks : []).filter(isRecord).flatMap((a): PoolWeekAsk[] =>
      typeof a.key === 'string' && isAskSortKey(a.key)
        ? [
            {
              key: a.key,
              settled: countOf(a.settled),
              suggested: countOf(a.suggested),
              taken: countOf(a.taken),
              medianMs: durationOf(a.medianMs),
              slowMs: durationOf(a.slowMs),
              open: countOf(a.open),
            },
          ]
        : [],
    ),
    supervisors: (Array.isArray(raw.supervisors) ? raw.supervisors : [])
      .filter(isRecord)
      .flatMap((s): PoolWeekSupervisor[] => {
        const level = SUPERVISOR_LEVELS.find((l) => l === s.level);
        return level === undefined
          ? []
          : [
              {
                level,
                supervisors: countOf(s.supervisors),
                wakes: countOf(s.wakes),
                acted: countOf(s.acted),
                costUsd: usdOf(s.costUsd) ?? 0,
                idleCostUsd: usdOf(s.idleCostUsd) ?? 0,
              },
            ];
      }),
  };
}

function durationOf(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : null;
}

function usdOf(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.round(raw * 100) / 100 : null;
}

/* Another fleet's claim about what may be summed, checked against this build's own
   vocabulary before it is believed — a key this build does not know is dropped
   rather than mirrored under a name nothing can label. An absent field is a fleet
   from before the section: nothing of its throughput sums, which is the safe answer.
   → docs/spec/pool.md */
function readMeasures(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((key): key is string => typeof key === 'string' && isThroughputMeasure(key));
}

/* Rebuilt field by field, so a row carrying a title, a `where` or anything else
   this build does not publish lands without it. → docs/spec/pool.md#the-lessons-section */
function readLessons(raw: unknown): PoolLessonRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).flatMap((row) => {
    const lesson = readLesson(row);
    return lesson === null ? [] : [lesson];
  });
}

function readLesson(row: Record<string, unknown>): PoolLessonRow | null {
  const kind = row.kind;
  if (kind !== 'ci' && kind !== 'review') return null;
  const cause = CAUSES_BY_KIND[kind as RemedyKind].find((c) => c === row.cause);
  const fix = LESSON_FIXES.find((f) => f === row.fix);
  const before = readPeriod(row.before);
  const after = row.after === null ? null : readPeriod(row.after);
  const prUrl = readUrl(row.prUrl);
  const mergedAt = readTimestamp(row.mergedAt);
  if (cause === undefined || fix === undefined || !isRecord(row.guards) || before === null) return null;
  if ((row.after !== null && after === null) || prUrl === null || mergedAt === null) return null;
  return {
    kind,
    cause,
    guards: { documented: countOf(row.guards.documented), undocumented: countOf(row.guards.undocumented) },
    fix,
    prUrl,
    mergedAt,
    before,
    after,
  };
}

function readUrl(raw: unknown): string | null {
  return typeof raw === 'string' && /^https?:\/\/\S+$/.test(raw) ? raw : null;
}

function readTimestamp(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

function readPeriod(raw: unknown): LessonPeriod | null {
  if (!isRecord(raw)) return null;
  return { misses: countOf(raw.misses), returns: countOf(raw.returns) };
}

function readRows(raw: unknown): PoolDigestDocument['byPhase'] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).flatMap((row) => {
    if (typeof row.day !== 'string' || typeof row.key !== 'string') return [];
    return [
      {
        day: row.day,
        key: row.key,
        count: countOf(row.count),
        costUsd: typeof row.costUsd === 'number' && Number.isFinite(row.costUsd) ? row.costUsd : null,
        partial: row.partial === true,
      },
    ];
  });
}

function countOf(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.trunc(raw) : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stableKeys(value: object): string[] {
  const keys = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return void node.forEach(walk);
    if (isRecord(node)) {
      for (const key of Object.keys(node)) {
        keys.add(key);
        walk(node[key]);
      }
    }
  };
  walk(value);
  return [...keys].sort();
}

export function poolDocumentPath(fleetId: string, kind: PoolClockKind): string {
  return `fleets/${fleetId}/${kind}.json`;
}

export function poolDocumentAddress(document: PoolDocument): string {
  return poolDocumentPath(document.fleetId, document.kind);
}
