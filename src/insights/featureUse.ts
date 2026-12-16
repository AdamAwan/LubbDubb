import type { ErrorLogEntry, FaultCount, FeatureUse, SurfaceReach } from '../types.js';
import { USAGE_SUBJECTS, VERBS_BY_SUBJECT } from '../usage/events.js';
import { faultCodeLabel, faultCodeOf } from './faultCodes.js';

// → docs/spec/insights.md#what-keeps-going-wrong, docs/spec/insights.md#what-are-people-using

interface Span {
  from: number;
  to: number;
}

function inside(at: string, window: Span): boolean {
  const t = Date.parse(at);
  return t > window.from && t <= window.to;
}

export function buildFaultCounts(errors: readonly ErrorLogEntry[], window: Span): FaultCount[] {
  const byCode = new Map<string, FaultCount>();
  for (const e of errors) {
    if (!inside(e.createdAt, window)) continue;
    const code = faultCodeOf(e);
    const row = byCode.get(code);
    if (row === undefined) {
      byCode.set(code, { code, label: faultCodeLabel(code), times: 1, lastAt: e.createdAt, example: e.message });
    } else {
      row.times += 1;
      if (e.createdAt >= row.lastAt) {
        row.lastAt = e.createdAt;
        row.example = e.message;
      }
    }
  }
  return [...byCode.values()].sort((a, b) => b.times - a.times || a.code.localeCompare(b.code));
}

/** Every feature the registry has, used or not: a feature nobody reached for is the reading. */
export function buildFeatureUse(reach: readonly SurfaceReach[], window: Span): FeatureUse[] {
  const rows = new Map<string, FeatureUse>(
    USAGE_SUBJECTS.map((subject) => [subject, { subject, label: featureLabel(subject), uses: 0, lastAt: null }]),
  );
  for (const r of reach) {
    if (!inside(r.at, window) || !isFeatureEvent(r.subject, r.verb)) continue;
    const row = rows.get(r.subject)!;
    row.uses += 1;
    if (row.lastAt === null || r.at > row.lastAt) row.lastAt = r.at;
  }
  return [...rows.values()].sort((a, b) => b.uses - a.uses || a.label.localeCompare(b.label));
}

export function isFeatureEvent(subject: string, verb: string): boolean {
  const verbs: readonly string[] | undefined = (VERBS_BY_SUBJECT as Record<string, readonly string[]>)[subject];
  return verbs?.includes(verb) ?? false;
}

export function featureLabel(subject: string): string {
  const words = subject.replace(/-/g, ' ');
  return (
    words.charAt(0).toUpperCase() +
    words
      .slice(1)
      .replace(/\bpr\b/g, 'PR')
      .replace(/\bci\b/g, 'CI')
  );
}
