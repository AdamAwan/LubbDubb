import type { MarkKind, PlaceKind, ThingKind } from '../types.js';
import type { TownPick } from '../wire.js';
import { MARKS, PLACES } from './catalogue.js';
import { chosen, hasWord, seedOf } from './words.js';

// → docs/spec/robot-town.md#small-things

const PLACE_KINDS = Object.keys(PLACES) as PlaceKind[];
const MARK_KINDS = Object.keys(MARKS) as MarkKind[];

/** Past this many, LubbDubb starts a new place rather than growing one further. */
const FULL = 8;

export type Offer = TownPick['offers'][number];

/** How many goals stand in each thing on one island. */
type Standing = ReadonlyMap<ThingKind, number>;

export function thingName(thing: ThingKind): string {
  return Object.hasOwn(PLACES, thing) ? PLACES[thing as PlaceKind] : MARKS[thing as MarkKind].name;
}

export function isThing(value: string): value is ThingKind {
  return Object.hasOwn(PLACES, value) || Object.hasOwn(MARKS, value);
}

/** The three a goal offers where it stands: always the same three while its island stays as it is. */
export function offersFor(goal: { number: number; title: string }, standing: Standing): Offer[] {
  const seed = seedOf(`thing ${String(goal.number)}`);
  const size = (thing: ThingKind): number => standing.get(thing) ?? 0;
  const offer = (why: Offer['why'], thing: ThingKind): Offer => ({
    why,
    thing,
    name: thingName(thing),
    count: size(thing) + 1,
  });
  const from = seed % PLACE_KINDS.length;
  const turned = [...PLACE_KINDS.slice(from), ...PLACE_KINDS.slice(0, from)];
  const fresh = turned.filter((kind) => size(kind) === 0).map((kind) => offer('new', kind));
  const grown = turned
    .filter((kind) => size(kind) > 0)
    .sort((a, b) => size(a) - size(b))
    .map((kind) => offer('grow', kind));
  const places = [...fresh.slice(0, 1), ...grown.slice(0, 1), ...fresh.slice(1), ...grown.slice(1)].slice(0, 2);
  const mark =
    MARK_KINDS.find((kind) => MARKS[kind].words.some((word) => hasWord(goal.title, word))) ??
    chosen<MarkKind>(['noticeboard', 'signpost'], seed);
  return [...places, offer('mark', mark)];
}

/** What LubbDubb picks: it grows a place until it is full, and then starts another. */
export function townPick(offers: readonly Offer[]): ThingKind {
  const grow = offers.find((o) => o.why === 'grow');
  if (grow !== undefined && grow.count <= FULL) return grow.thing;
  return (offers.find((o) => o.why === 'new') ?? grow ?? (offers[0] as Offer)).thing;
}
