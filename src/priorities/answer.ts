import { lastJsonObject } from '../agents/jsonAnswer.js';
import type { RankingAsk, RankingEntry } from '../types.js';

// → docs/spec/14-priorities.md#the-answer

const REASON_MAX = 300;

export type ParsedRanking =
  | { ok: true; summary: string; entries: RankingEntry[]; asks: RankingAsk[]; dropped: string[] }
  | { ok: false; why: string };

export function parseRanking(
  text: string,
  shown: ReadonlySet<string>,
  shownAsks: ReadonlySet<string> = new Set(),
): ParsedRanking {
  const json = lastJsonObject(text);
  if (json === null) return { ok: false, why: 'the answer held no JSON object' };
  const order = (json as { order?: unknown }).order ?? (shown.size === 0 ? [] : undefined);
  if (!Array.isArray(order)) return { ok: false, why: 'the answer had no "order" list' };
  const dropped: string[] = [];
  const entries = placed(order, shown, dropped);
  if (entries.length === 0 && shown.size > 0)
    return { ok: false, why: 'the answer placed none of the origins it was shown' };
  const said = (json as { summary?: unknown }).summary;
  const summary = typeof said === 'string' && said.trim() !== '' ? said.trim().slice(0, REASON_MAX) : 'Ordered.';
  return { ok: true, summary, entries, asks: urgentAsks(json, shownAsks, dropped), dropped };
}

/** Every ask shown, each carrying the reason the answer gave to handle it first, or none. */
function urgentAsks(json: unknown, shownAsks: ReadonlySet<string>, dropped: string[]): RankingAsk[] {
  const reasons = new Map<string, string>();
  const urgent = (json as { urgent?: unknown }).urgent;
  for (const raw of Array.isArray(urgent) ? urgent : []) {
    const ask = (raw as { ask?: unknown } | null)?.ask;
    const reason = (raw as { reason?: unknown } | null)?.reason;
    if (typeof ask !== 'string' || !shownAsks.has(ask) || typeof reason !== 'string' || reason.trim() === '') {
      dropped.push(typeof ask === 'string' ? ask : JSON.stringify(raw));
      continue;
    }
    if (!reasons.has(ask)) reasons.set(ask, reason.trim().slice(0, REASON_MAX));
  }
  return [...shownAsks].map((askId) => ({ askId, reason: reasons.get(askId) ?? null }));
}

function placed(order: unknown[], shown: ReadonlySet<string>, dropped: string[]): RankingEntry[] {
  const entries: RankingEntry[] = [];
  const seen = new Set<string>();
  for (const raw of order) {
    const origin = (raw as { origin?: unknown } | null)?.origin;
    const reason = (raw as { reason?: unknown } | null)?.reason;
    if (typeof origin !== 'string' || !shown.has(origin) || seen.has(origin)) {
      dropped.push(typeof origin === 'string' ? origin : JSON.stringify(raw));
      continue;
    }
    if (typeof reason !== 'string' || reason.trim() === '') {
      dropped.push(origin);
      continue;
    }
    seen.add(origin);
    entries.push({ origin, rank: entries.length, reason: reason.trim().slice(0, REASON_MAX) });
  }
  return entries;
}
