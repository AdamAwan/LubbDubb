import { byKind } from './cards/index.js';

export { FAMILY_ORDER, familyOf } from './cards/index.js';

// → docs/spec/11-needs-you.md#one-card

/** The word the kind is named by, wherever an ask is drawn — the cockpit, and the card `ask_next` hands Claude Code. */
export const KIND_LABEL = byKind((card) => card.label);

/** @public shared with the needs band, which dresses the same ask in the same tone, and with `ask_next`'s card */
export const KIND_TONE = byKind((card) => card.tone);

/** @public shared with the needs band, the ask panel and `ask_next`'s card, which name the ask the same */
export const KIND_SYMBOL = byKind((card) => card.symbol);

/** What answering a kind is, as its press says it. */
export const KIND_VERB = byKind((card) => card.verb);
