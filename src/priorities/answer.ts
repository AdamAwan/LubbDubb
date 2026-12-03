import type { RankingEntry } from '../types.js';

// → docs/spec/14-priorities.md#the-answer

const REASON_MAX = 300;

export type ParsedRanking =
  { ok: true; summary: string; entries: RankingEntry[]; dropped: string[] } | { ok: false; why: string };

export function parseRanking(text: string, shown: ReadonlySet<string>): ParsedRanking {
  const json = lastJsonObject(text);
  if (json === null) return { ok: false, why: 'the answer held no JSON object' };
  const order = (json as { order?: unknown }).order;
  if (!Array.isArray(order)) return { ok: false, why: 'the answer had no "order" list' };
  const entries: RankingEntry[] = [];
  const dropped: string[] = [];
  const placed = new Set<string>();
  for (const raw of order) {
    const origin = (raw as { origin?: unknown } | null)?.origin;
    const reason = (raw as { reason?: unknown } | null)?.reason;
    if (typeof origin !== 'string' || !shown.has(origin) || placed.has(origin)) {
      dropped.push(typeof origin === 'string' ? origin : JSON.stringify(raw));
      continue;
    }
    if (typeof reason !== 'string' || reason.trim() === '') {
      dropped.push(origin);
      continue;
    }
    placed.add(origin);
    entries.push({ origin, rank: entries.length, reason: reason.trim().slice(0, REASON_MAX) });
  }
  if (entries.length === 0) return { ok: false, why: 'the answer placed none of the origins it was shown' };
  const said = (json as { summary?: unknown }).summary;
  const summary = typeof said === 'string' && said.trim() !== '' ? said.trim().slice(0, REASON_MAX) : 'Ordered.';
  return { ok: true, summary, entries, dropped };
}

export function lastJsonObject(text: string): unknown {
  const fences = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]!);
  for (const body of fences.reverse()) {
    const parsed = tryParse(body);
    if (parsed !== null) return parsed;
  }
  const end = text.lastIndexOf('}');
  for (let start = text.indexOf('{'); start !== -1 && start < end; start = text.indexOf('{', start + 1)) {
    const parsed = tryParse(text.slice(start, end + 1));
    if (parsed !== null) return parsed;
  }
  return null;
}

function tryParse(body: string): unknown {
  try {
    const value: unknown = JSON.parse(body);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null;
  } catch {
    // Not JSON; the caller tries the next candidate.
    return null;
  }
}
