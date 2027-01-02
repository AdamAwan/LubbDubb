import type { CardFront, SentCard, TownFacts } from '../types.js';
import { cardLines, hoursTaken, type CardCase } from './cardLines.js';

// → docs/spec/robot-town.md#postcards

const EXPRESS_HOURS = 6;
const LONG_DAYS = 14;
const MANY_QUESTIONS = 5;
const SEVERAL_PARTS = 3;
const DAWN = 5;

/** Each front and when it is true, rarest first. Those marked `quiet` rest on something not having happened. */
const RULES: readonly { front: CardFront; quiet?: true; when: (card: CardCase) => boolean }[] = [
  { front: 'grand-opening', quiet: true, when: (c) => c.lastFloor !== null },
  { front: 'found-bug', when: (c) => c.facts.foundCause },
  { front: 'match', when: (c) => c.facts.sentBack > 0 },
  { front: 'ghost', when: (c) => c.facts.agentDied },
  { front: 'wish-dry', when: (c) => c.facts.ciFailures > 0 },
  { front: 'twenty-questions', when: (c) => c.facts.questions >= MANY_QUESTIONS },
  { front: 'full-speed', when: (c) => c.facts.priority },
  { front: 'all-parts', when: (c) => c.facts.parts >= SEVERAL_PARTS && c.allMerged },
  { front: 'night-shift', quiet: true, when: (c) => c.setOff.some((at) => new Date(at).getHours() < DAWN) },
  { front: 'express', quiet: true, when: (c) => (hoursTaken(c) ?? Infinity) <= EXPRESS_HOURS },
  { front: 'long-haul', quiet: true, when: (c) => (hoursTaken(c) ?? 0) >= LONG_DAYS * 24 },
  { front: 'hole-in-one', quiet: true, when: (c) => c.facts.parts === 1 && c.facts.questions === 0 },
  { front: 'no-questions', quiet: true, when: (c) => c.facts.questions === 0 },
  { front: 'small-mighty', quiet: true, when: (c) => c.facts.parts === 1 },
  { front: 'greetings', quiet: true, when: () => true },
];

const SCORES: Partial<Record<CardFront, (facts: TownFacts) => string>> = {
  match: ({ sentBack }) => `${String(sentBack + 1)} – ${String(sentBack)}`,
  'wish-dry': ({ ciFailures }) => String(ciFailures),
  'twenty-questions': ({ questions }) => String(questions),
  'all-parts': ({ parts }) => String(parts),
};

/** The card a goal sends; null where nobody worked on it, or where it is from before the town and nothing stands out. */
export function sendCard(card: CardCase): SentCard | null {
  if (card.crew.length === 0) return null;
  const rule = RULES.find((r) => !(card.before && r.quiet === true) && r.when(card));
  if (rule === undefined) return null;
  const score = SCORES[rule.front]?.(card.facts) ?? null;
  return { front: rule.front, score, crew: card.crew, lines: cardLines(rule.front, card) };
}
