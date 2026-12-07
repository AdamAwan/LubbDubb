import { createHash } from 'node:crypto';
import { lastJsonObject } from '../agents/jsonAnswer.js';
import type { LaterItem, LaterJudgement } from '../types.js';

// → docs/spec/16-inbox.md#coming-back

const MAX_SHOWN = 100;
const BODY_MAX = 600;
const WHY_MAX = 300;
export const MAX_MATCHES = 5;

export interface RelatedGoal {
  number: number;
  title: string;
  feature: { number: number; title: string } | null;
}

export function goalPrint(goal: RelatedGoal): string {
  return `${goal.title}\n${goal.feature?.title ?? ''}`;
}

export function itemPrint(item: LaterItem): string {
  const digest = createHash('sha256').update(`${item.title}\n${item.body}`).digest('hex').slice(0, 12);
  return `${item.id}:${digest}`;
}

/** Named for the goal or its feature: offered without a judgement. */
export function namedFor(item: LaterItem, goal: RelatedGoal): boolean {
  return item.about !== null && (item.about === goal.number || item.about === goal.feature?.number);
}

/** A verdict holds while the goal's titles are unchanged and every item now in Later was among those judged. */
export function isFresh(
  judgement: LaterJudgement | undefined,
  goal: RelatedGoal,
  items: readonly LaterItem[],
): boolean {
  if (judgement === undefined || judgement.goal !== goalPrint(goal) || !Array.isArray(judgement.seen)) return false;
  const seen = new Set(judgement.seen);
  return items.every((item) => seen.has(itemPrint(item)));
}

/** The items a match turn is asked about: not named for the goal, and not turned away from it. */
export function candidates(items: readonly LaterItem[], goal: RelatedGoal): LaterItem[] {
  return items.filter((item) => !namedFor(item, goal) && !item.notRelated.includes(goal.number)).slice(0, MAX_SHOWN);
}

export function renderMatchMessage(goal: RelatedGoal, items: readonly LaterItem[]): string {
  const lines = ['# One goal to match', '', `Goal: #${goal.number} ${goal.title}`];
  if (goal.feature) lines.push(`Its feature: #${goal.feature.number} ${goal.feature.title}`);
  lines.push('', '## Parked items', '');
  for (const item of items) {
    lines.push(`- ${item.id} (${item.kind}${item.from ? `, from ${item.from}` : ''}): ${item.title}`);
    if (item.body !== '') lines.push(`  ${item.body.slice(0, BODY_MAX).replace(/\s*\n\s*/g, ' ')}`);
  }
  return lines.join('\n');
}

type ParsedMatch = { ok: true; related: { id: string; why: string }[] } | { ok: false; why: string };

/** Reads the match turn's answer; an id it was not shown is dropped. */
export function parseMatch(answer: string, shown: ReadonlySet<string>): ParsedMatch {
  const json = lastJsonObject(answer);
  if (json === null) return { ok: false, why: 'the answer held no JSON object' };
  const raw = (json as { related?: unknown }).related;
  if (!Array.isArray(raw)) return { ok: false, why: 'the answer had no "related" list' };
  const related: { id: string; why: string }[] = [];
  for (const entry of raw) {
    const e = (entry ?? {}) as Record<string, unknown>;
    if (typeof e.id !== 'string' || !shown.has(e.id) || related.some((r) => r.id === e.id)) continue;
    related.push({ id: e.id, why: typeof e.why === 'string' ? e.why.trim().slice(0, WHY_MAX) : '' });
    if (related.length === MAX_MATCHES) break;
  }
  return { ok: true, related };
}
