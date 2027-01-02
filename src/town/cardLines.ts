import type { CardFront, SentCard, TownFacts } from '../types.js';
import { capital, chosen, numberWord, seedOf, times } from './words.js';

// → docs/spec/robot-town.md#postcards

const HOUR_MS = 60 * 60 * 1000;
const LINE = 27;
const MOST_LINES = 8;

/** What a postcard may speak of. A goal from before the town has no start, and only what was written down then. */
export interface CardCase {
  number: number;
  finishedAt: string;
  facts: TownFacts;
  allMerged: boolean;
  before: boolean;
  /** How many floors its building has, where this was the last of them. */
  lastFloor: number | null;
  /** When each robot set off for it. */
  setOff: readonly string[];
  crew: SentCard['crew'];
}

export function hoursTaken(card: CardCase): number | null {
  if (card.facts.startedAt === null) return null;
  return Math.max(0, Date.parse(card.finishedAt) - Date.parse(card.facts.startedAt)) / HOUR_MS;
}

const HELLO = ['Dear all,', 'Hello from the town,', 'To whoever is at home,'];
const BYE = ['Yours', 'Love', 'Best wishes', 'Wave back'];

type Say = (card: CardCase) => string;

const floors: Say = (c) => capital(numberWord(c.lastFloor ?? 0));
const parts: Say = (c) => numberWord(c.facts.parts);
const back: Say = (c) => times(c.facts.sentBack);
const red: Say = (c) => times(c.facts.ciFailures);
const asked: Say = (c) => capital(numberWord(c.facts.questions));
const days: Say = (c) => numberWord(Math.floor((hoursTaken(c) ?? 0) / 24));
const hours: Say = (c) => {
  const under = Math.floor(hoursTaken(c) ?? 0) + 1;
  return under === 1 ? 'an hour' : `${numberWord(under)} hours`;
};

const BODIES: Readonly<Record<CardFront, readonly Say[]>> = {
  'grand-opening': [
    (c) => `That was the last floor on the list. ${floors(c)} of them now. Please wipe your feet.`,
    (c) => `${floors(c)} floors, and nothing left on the list. Has anybody seen the big scissors?`,
    (c) => `The top floor is on, and the list is empty. ${floors(c)} floors. We are not carrying the piano up.`,
  ],
  'found-bug': [
    () => 'We went looking for the cause, and there it was. It looked as surprised as we did.',
    () => 'We found out why it happened. We are keeping the magnifying glass.',
    () => 'We found the cause. It was hiding, but not very well.',
  ],
  match: [
    (c) => `A person sent it back ${back(c)}. We sent it back again. Good game.`,
    (c) => `It came back ${back(c)} for changes. We made the changes. I have told nobody this.`,
    (c) => `Sent back ${back(c)}, and in the end it stayed. Oranges at half time.`,
  ],
  ghost: [
    () => 'One of us stopped dead in the middle. The goal got done anyway. We speak of it softly.',
    () => 'Something went bump half way through. It still got done. We left a light on.',
    () => 'We lost one along the way. The goal is finished. Please do not ask about the noises.',
  ],
  'wish-dry': [
    (c) => `It rained ${red(c)}. That is what we call it when the checks go red.`,
    (c) => `The checks went red ${red(c)}. We brought the umbrella. We got wet anyway.`,
    (c) => `Red checks, ${red(c)}. We have hung our socks on the line.`,
  ],
  'twenty-questions': [
    (c) => `${asked(c)} questions, and you were asked every one. Thank you for not hiding.`,
    (c) => `${asked(c)} questions! We only meant to ask the one.`,
    (c) => `We had questions. ${asked(c)} of them. You have the patience of a lighthouse.`,
  ],
  'full-speed': [
    () => 'You said this one first, so this one went first. Hold on to your hat.',
    () => 'This one jumped the queue. You told it to. We saw you.',
    () => 'You marked this one to go first. We have never run with a ladder before.',
  ],
  'all-parts': [
    (c) => `It came in ${parts(c)} parts, and all ${parts(c)} are merged. No screws left over.`,
    (c) => `${capital(parts(c))} parts, all merged. We did not even look at the instructions.`,
    (c) => `All ${parts(c)} parts are in. We are as surprised as you are.`,
  ],
  'night-shift': [
    () => 'One of us set off for this before five in the morning. There was no toast.',
    () => 'We were at this in the small hours. The owl says hello.',
    () => 'Somebody started work in the middle of the night. It was one of us. Yawn.',
  ],
  express: [
    (c) => `Start to finish in under ${hours(c)}. We kept our coats on.`,
    (c) => `Under ${hours(c)}, door to door. Did you blink?`,
    (c) => `That took less than ${hours(c)}. We have sat down now.`,
  ],
  'long-haul': [
    (c) => `It was ${days(c)} days from start to finish. We ran out of sandwiches.`,
    (c) => `${capital(days(c))} days on this one. We have named the plant.`,
    (c) => `We set off ${days(c)} days before we got here. Are we there yet? Yes.`,
  ],
  'hole-in-one': [
    () => 'One part. We saw no red checks, and had no questions for you. Please frame this.',
    () => 'In one! We saw nothing go red. We are trying to look calm.',
    () => 'One part, and no questions for you. We saw no red checks. I am keeping the ball.',
  ],
  'no-questions': [
    () => 'We had no questions for you this time. You may put your feet up.',
    () => 'Not one question for you. You are welcome.',
    () => 'No questions for you on this one. It was hard to keep quiet.',
  ],
  'small-mighty': [
    () => 'It was only the one part. We made a fuss of it anyway.',
    () => 'One part, and it is done. Small things count. We counted it.',
    () => 'Just one part. It very nearly fitted in a pocket.',
  ],
  greetings: [
    () => 'It is finished! We wanted you to know.',
    () => 'The goal is done. Wish you were here.',
    () => 'All done here. The view is lovely and so is the goal.',
  ],
};

/** One more true thing, where the front did not already say it. */
const EXTRAS: readonly { front: CardFront; when: (c: CardCase) => boolean; say: Say }[] = [
  { front: 'match', when: (c) => c.facts.sentBack > 0, say: (c) => `It was sent back ${back(c)}.` },
  { front: 'wish-dry', when: (c) => c.facts.ciFailures > 0, say: (c) => `It rained ${red(c)}.` },
  {
    front: 'all-parts',
    when: (c) => c.allMerged && c.facts.parts > 1,
    say: (c) => `${capital(parts(c))} parts, all merged.`,
  },
  { front: 'full-speed', when: (c) => c.facts.priority, say: () => 'You asked for it first.' },
];

/** The note on the back: one of a few fixed sentences for its front, picked by the goal's number, each true of the goal. */
export function cardLines(front: CardFront, card: CardCase): string[] {
  const seed = seedOf(`card ${String(card.number)}`);
  const [signer, ...others] = turned(card.crew, seed).map((robot) => robot.name);
  const note = [chosen(HELLO, seed >>> 3), ...wrapped(chosen(BODIES[front], seed >>> 5)(card)), ...company(others)];
  const extra = EXTRAS.find((e) => e.front !== front && e.when(card));
  const more = extra === undefined ? [] : wrapped(extra.say(card));
  if (note.length + more.length < MOST_LINES) note.push(...more);
  return [...note, `${chosen(BYE, seed >>> 7)}, ${signer ?? ''}`];
}

function company(others: readonly string[]): string[] {
  const [first, second] = others;
  if (first === undefined) return [];
  if (second === undefined) return wrapped(`${first} was there too.`);
  if (others.length === 2) return wrapped(`${first} and ${second} were there too.`);
  return wrapped(`${first} came too, and ${numberWord(others.length - 1)} more.`);
}

function turned<T>(items: readonly T[], seed: number): T[] {
  const from = seed % items.length;
  return [...items.slice(from), ...items.slice(0, from)];
}

function wrapped(text: string): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + word.length < LINE) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}
