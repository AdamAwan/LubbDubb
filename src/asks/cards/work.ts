import { authoredFrame, goalTag, taskOf, type AskFrame, type FamilyCards } from './card.js';
import type { AskDraft, AskInputs } from '../queue.js';

// → docs/spec/needs-you.md#one-card

function goalWaiting(row: AskDraft, what: string): string | null {
  const goal = goalTag(row);
  return goal === null ? null : `${goal} ${what} until this is done`;
}

function taskFrame(row: AskDraft, inputs: AskInputs, defaults: AskFrame): AskFrame {
  return { ...defaults, ...authoredFrame(taskOf(row, inputs)) };
}

export const WORK_CARDS: FamilyCards<'work'> = {
  bench: {
    label: 'Bench',
    symbol: '\u25c6',
    tone: 'blue',
    verb: 'Do it',
    urgency: 'next',
    stage: 2,
    frame: (row, inputs) =>
      taskFrame(row, inputs, {
        why: 'Only a person can do this; an agent has no way to',
        waiting: goalWaiting(row, 'can’t move on'),
      }),
  },
  close_out: {
    label: 'Close-out',
    symbol: '\u2691',
    tone: 'green',
    verb: 'Close it out',
    urgency: 'next',
    stage: 2,
    frame: (row, inputs) =>
      taskFrame(row, inputs, {
        why: 'Only a person can confirm the work is finished and close it out',
        waiting: goalWaiting(row, 'can’t close'),
      }),
  },
  validate: {
    label: 'Run checks',
    symbol: '\u2713',
    tone: 'green',
    verb: 'Run the checks',
    urgency: 'later',
    stage: 2,
    frame: (row, inputs) =>
      taskFrame(row, inputs, {
        why: 'Only a person can run these checks on the real thing',
        waiting: goalWaiting(row, 'can’t be called verified'),
      }),
  },
  watch_reading: {
    label: 'Take a reading',
    symbol: '\u25d4',
    tone: 'blue',
    verb: 'Take reading',
    urgency: 'next',
    stage: 4,
    frame: (row, inputs) =>
      taskFrame(row, inputs, {
        why: 'Only a person can take this reading from the live system',
        waiting: goalWaiting(row, 'can’t be called healthy'),
      }),
  },
  unwatched: {
    label: 'Unseen stories',
    symbol: '\u25cb',
    tone: 'amber',
    verb: 'Pick stories',
    urgency: 'next',
    stage: 4,
    frame: (row, inputs) =>
      taskFrame(row, inputs, {
        why: 'Only a person can choose which stories the fleet should start watching',
        waiting: null,
      }),
  },
  spot_check: {
    label: 'Spot-check',
    symbol: '\u2690',
    tone: 'blue',
    verb: 'Look it over',
    urgency: 'later',
    stage: 4,
    frame: (row, inputs) =>
      taskFrame(row, inputs, {
        why: 'Your switches let these through without a click; only you can say they were right',
        waiting: null,
      }),
  },
};
