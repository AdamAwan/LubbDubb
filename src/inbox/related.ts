import type { LaterItem, LaterJudgement, LaterMatch } from '../types.js';
import { isFresh, MAX_MATCHES, namedFor, type RelatedGoal } from './matchJudge.js';

// → docs/spec/16-inbox.md#coming-back

const MIN_SHARED = 2;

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

/**
 * The parked items that look related to a goal: named for it or its feature, then those a fresh match turn
 * judged related, or, with no fresh verdict, those sharing words with the goal's and feature's titles.
 */
export function relatedLater(items: readonly LaterItem[], goal: RelatedGoal, judgement?: LaterJudgement): LaterMatch[] {
  const offered = items.filter((item) => !item.notRelated.includes(goal.number));
  const named: LaterMatch[] = offered
    .filter((item) => namedFor(item, goal))
    .map((item) => ({ item, shared: [], why: null }));
  const rest = offered.filter((item) => !namedFor(item, goal));
  const others =
    judgement !== undefined && judgement.failure === null && isFresh(judgement, goal, items)
      ? judged(rest, judgement)
      : overlapping(rest, goal);
  return [...named, ...others].slice(0, MAX_MATCHES);
}

function judged(items: readonly LaterItem[], judgement: LaterJudgement): LaterMatch[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  return judgement.related.flatMap(({ id, why }) => {
    const item = byId.get(id);
    return item === undefined ? [] : [{ item, shared: [], why }];
  });
}

function overlapping(items: readonly LaterItem[], goal: RelatedGoal): LaterMatch[] {
  const goalWords = words(`${goal.title} ${goal.feature?.title ?? ''}`);
  return items
    .map((item) => ({ item, shared: [...words(`${item.title} ${item.body}`)].filter((w) => goalWords.has(w)) }))
    .filter((m) => m.shared.length >= MIN_SHARED)
    .sort((a, b) => b.shared.length - a.shared.length)
    .map((m) => ({ ...m, why: null }));
}
