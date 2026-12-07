import type { FamilyCards } from './card.js';
import type { AskDraft } from '../queue.js';

// → docs/spec/11-needs-you.md#one-card

const prOf = (row: AskDraft): string => (row.prNumber === undefined ? 'The PR' : `PR #${row.prNumber}`);

export const DESCRIPTION_CARDS: FamilyCards<'descriptions'> = {
  describe: {
    label: 'Describe',
    symbol: '\u270e',
    tone: 'blue',
    verb: 'Describe it',
    urgency: 'next',
    stage: 1,
    frame: (row) => ({
      why: 'Writing it is how you come to understand the change, so a person has to; an agent’s draft would not do',
      waiting: `${prOf(row)} can’t be reviewed until it says what it does`,
    }),
  },
  description_wrong: {
    label: 'Description',
    symbol: '\u2260',
    tone: 'amber',
    verb: 'Fix it',
    urgency: 'next',
    stage: 1,
    frame: (row) => ({
      why: 'The description is yours, and the check found it claims something the diff does not do',
      waiting: `${prOf(row)} can’t be reviewed on a description that misstates it`,
    }),
  },
  description_note: {
    label: 'Description note',
    symbol: '\u00b6',
    tone: 'blue',
    verb: 'Read it',
    urgency: 'later',
    stage: 1,
    frame: () => ({
      why: 'The diff does something your description leaves out; only you can decide whether to add it',
      waiting: null,
    }),
  },
};
