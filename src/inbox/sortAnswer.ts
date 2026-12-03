import { randomBytes } from 'node:crypto';
import { lastJsonObject } from '../agents/jsonAnswer.js';
import type { InboxItem, InboxItemKind } from '../types.js';

// → docs/spec/16-inbox.md#the-answer

const KINDS: readonly InboxItemKind[] = ['work', 'feedback', 'decision', 'preference'];
const MAX_ITEMS = 30;
const TITLE_MAX = 200;
const QUOTE_MAX = 600;
const WHY_MAX = 300;

type Parsed = { ok: true; items: InboxItem[]; dropped: number } | { ok: false; why: string };

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Reads the sorting turn's answer; a home not among the numbers it was shown becomes null. */
export function parseSort(answer: string, shown: ReadonlySet<number>): Parsed {
  const json = lastJsonObject(answer);
  if (json === null) return { ok: false, why: 'the answer held no JSON object' };
  const raw = (json as { items?: unknown }).items;
  if (!Array.isArray(raw)) return { ok: false, why: 'the answer had no "items" list' };
  const items: InboxItem[] = [];
  let dropped = 0;
  for (const entry of raw.slice(0, MAX_ITEMS)) {
    const e = (entry ?? {}) as Record<string, unknown>;
    const kind = KINDS.find((k) => k === e.kind);
    const title = text(e.title, TITLE_MAX);
    if (kind === undefined || title === '') {
      dropped++;
      continue;
    }
    const home = typeof e.home === 'number' && shown.has(e.home) ? e.home : null;
    items.push({
      id: `i-${randomBytes(3).toString('hex')}`,
      kind,
      title,
      quote: text(e.quote, QUOTE_MAX),
      home,
      why: text(e.why, WHY_MAX),
      state: 'open',
      outcome: null,
      laterId: null,
    });
  }
  return { ok: true, items, dropped: dropped + Math.max(0, raw.length - MAX_ITEMS) };
}
