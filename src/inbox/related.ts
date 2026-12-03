import type { LaterItem, LaterMatch } from '../types.js';

// → docs/spec/16-inbox.md#coming-back

const MIN_SHARED = 2;
const MAX_MATCHES = 5;

const STOP = new Set(
  (
    'about above after again also because been before being below between both could does doing down during each ' +
    'from further have having here into just like make more most need needs only other over same should some such ' +
    'than that their them then there these they this those through under until very want wants were what when ' +
    'where which while will with would your page time thing things work stuff look looks maybe later soon'
  ).split(' '),
);

function words(text: string): Set<string> {
  const found = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 4 || STOP.has(raw)) continue;
    found.add(raw.length > 4 && raw.endsWith('s') ? raw.slice(0, -1) : raw);
  }
  return found;
}

export interface RelatedGoal {
  number: number;
  title: string;
  feature: { number: number; title: string } | null;
}

/** The parked items that look related to a goal: named for it or its feature, or sharing words with their titles. */
export function relatedLater(items: readonly LaterItem[], goal: RelatedGoal): LaterMatch[] {
  const goalWords = words(`${goal.title} ${goal.feature?.title ?? ''}`);
  const homes = new Set([goal.number, ...(goal.feature ? [goal.feature.number] : [])]);
  const scored: { match: LaterMatch; score: number }[] = [];
  for (const item of items) {
    if (item.notRelated.includes(goal.number)) continue;
    const shared = [...words(`${item.title} ${item.body}`)].filter((w) => goalWords.has(w));
    const named = item.about !== null && homes.has(item.about);
    if (!named && shared.length < MIN_SHARED) continue;
    scored.push({ match: { item, shared: named ? [] : shared }, score: (named ? 100 : 0) + shared.length });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_MATCHES)
    .map((s) => s.match);
}
