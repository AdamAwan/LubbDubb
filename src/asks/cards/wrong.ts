import { authoredFrame, goalTag, taskOf, type FamilyCards } from './card.js';

// → docs/spec/11-needs-you.md#one-card

export const WRONG_CARDS: FamilyCards<'wrong'> = {
  watch: {
    label: 'Watch',
    symbol: '\u25ce',
    tone: 'amber',
    verb: 'Take a look',
    urgency: 'later',
    stage: 4,
    frame: (row, inputs) => ({
      why: 'The live system is not reading as expected, and only a person can judge whether it matters',
      waiting: goalTag(row) === null ? null : `${goalTag(row)} can’t be called healthy until you have looked`,
      ...authoredFrame(taskOf(row, inputs)),
    }),
  },
};
