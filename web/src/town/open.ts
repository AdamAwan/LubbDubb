import type { ThingKind } from '../types.js';

// → docs/spec/robot-town.md#the-page

/** What is open over the town, as the address bar keeps it. */
export type TownOpen =
  | `robot:${number}`
  | `feature:${number}`
  | `place:${string}:${ThingKind}`
  | 'tailor'
  | 'toys'
  | 'themes'
  | 'cards'
  | `card:${number}`
  | `pick:${number}`;

export type OpenThing =
  | { kind: 'robot'; robot: number }
  | { kind: 'feature'; feature: number }
  | { kind: 'place'; island: string; thing: string }
  | { kind: 'card' | 'pick'; goal: number }
  | { kind: 'tailor' | 'toys' | 'themes' | 'cards' };

const PLAIN = ['tailor', 'toys', 'themes', 'cards'] as const;

export const openPlace = (island: string, thing: ThingKind): TownOpen => `place:${island}:${thing}`;

/** Null where the text names nothing the town can open. An island's id may hold a colon; a thing's never does. */
export function readOpen(text: string): OpenThing | null {
  const plain = PLAIN.find((name) => name === text);
  if (plain !== undefined) return { kind: plain };
  const numbered = /^(robot|feature|card|pick):([1-9]\d*)$/.exec(text);
  if (numbered) {
    const number = Number(numbered[2]);
    if (numbered[1] === 'robot') return { kind: 'robot', robot: number };
    if (numbered[1] === 'feature') return { kind: 'feature', feature: number };
    return { kind: numbered[1] === 'card' ? 'card' : 'pick', goal: number };
  }
  const place = /^place:(.+):([a-z-]+)$/.exec(text);
  return place ? { kind: 'place', island: place[1] ?? '', thing: place[2] ?? '' } : null;
}

export function parseOpen(text: string | null): TownOpen | null {
  return text !== null && readOpen(text) !== null ? (text as TownOpen) : null;
}
