import type { AskFamily, AskKind, CardKind } from './card.js';
import { FAMILY_KINDS } from './card.js';
import { WRONG_CARDS } from './wrong.js';
import { QUESTION_CARDS } from './questions.js';
import { DECISION_CARDS } from './decisions.js';
import { WORK_CARDS } from './work.js';
import { DESCRIPTION_CARDS } from './descriptions.js';
import { FLEET_CARDS } from './fleet.js';

// → docs/spec/11-needs-you.md#one-card

/** Every kind's card. Total over {@link AskKind}: a kind declared in `FAMILY_KINDS` and not defined fails the typecheck. */
export const CARDS: Record<AskKind, CardKind> = {
  ...WRONG_CARDS,
  ...QUESTION_CARDS,
  ...DECISION_CARDS,
  ...WORK_CARDS,
  ...DESCRIPTION_CARDS,
  ...FLEET_CARDS,
};

/** The families in the order Needs you draws them. */
export const FAMILY_ORDER = Object.keys(FAMILY_KINDS) as AskFamily[];

const FAMILY_OF = new Map<AskKind, AskFamily>(
  FAMILY_ORDER.flatMap((family) => FAMILY_KINDS[family].map((kind) => [kind, family] as const)),
);

/** Which family a kind stands in. */
export function familyOf(kind: AskKind): AskFamily {
  return FAMILY_OF.get(kind) ?? 'fleet';
}

/** One field of every card, keyed by kind. */
export function byKind<T>(read: (card: CardKind) => T): Record<AskKind, T> {
  return Object.fromEntries(Object.entries(CARDS).map(([kind, card]) => [kind, read(card)])) as Record<AskKind, T>;
}
