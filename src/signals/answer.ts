import { lastJsonObject } from '../agents/jsonAnswer.js';
import type { KeptSignal } from '../store/signals.js';

// → docs/spec/18-signals.md#the-answer

const SUMMARY_MAX = 2_000;
const LINE_MAX = 300;
const NAME_MAX = 64;
const SIGNALS_MAX = 30;
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type ParsedSignals =
  { ok: true; summary: string; signals: KeptSignal[]; dropped: string[] } | { ok: false; why: string };

export function parseSignals(text: string, fresh: { minFreshMinutes: number; maxFreshMinutes: number }): ParsedSignals {
  const json = lastJsonObject(text);
  if (json === null) return { ok: false, why: 'the answer held no JSON object' };
  const list = (json as { signals?: unknown }).signals;
  if (!Array.isArray(list)) return { ok: false, why: 'the answer had no "signals" list' };
  const signals: KeptSignal[] = [];
  const dropped: string[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const { name, summary, freshForMinutes } = (raw ?? {}) as Record<string, unknown>;
    const label = typeof name === 'string' ? name : JSON.stringify(raw);
    const kept = typeof summary === 'string' ? summary.trim() : '';
    if (typeof name !== 'string' || name.length > NAME_MAX || !NAME.test(name) || seen.has(name) || kept === '') {
      dropped.push(label);
      continue;
    }
    if (signals.length >= SIGNALS_MAX) {
      dropped.push(name);
      continue;
    }
    seen.add(name);
    signals.push({ name, summary: kept.slice(0, SUMMARY_MAX), freshForMinutes: clampMinutes(freshForMinutes, fresh) });
  }
  const said = (json as { summary?: unknown }).summary;
  const summary = typeof said === 'string' && said.trim() !== '' ? said.trim().slice(0, LINE_MAX) : 'Refreshed.';
  return { ok: true, summary, signals, dropped };
}

function clampMinutes(value: unknown, fresh: { minFreshMinutes: number; maxFreshMinutes: number }): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fresh.minFreshMinutes;
  return Math.min(fresh.maxFreshMinutes, Math.max(fresh.minFreshMinutes, Math.round(value)));
}
