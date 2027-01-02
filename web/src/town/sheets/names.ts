import type { MarkKind, OutfitId, PlaceKind, RoofId, ThingKind, Trade } from '../../types.js';

// → docs/spec/robot-town.md#the-sheets

export const TRADES: readonly { trade: Trade; name: string; does: string; doing: string }[] = [
  { trade: 'builder', name: 'Builder', does: 'Writes the code, and fixes it', doing: 'building' },
  { trade: 'planner', name: 'Planner', does: 'Works out how a goal will be done', doing: 'planning' },
  { trade: 'reviewer', name: 'Reviewer', does: 'Reads the work before it merges', doing: 'reviewing' },
  { trade: 'tester', name: 'Tester', does: 'Checks that the work works', doing: 'testing' },
  { trade: 'investigator', name: 'Investigator', does: 'Finds out what went wrong', doing: 'investigating' },
];

export const tradeOf = (trade: Trade): (typeof TRADES)[number] =>
  TRADES.find((each) => each.trade === trade) ?? TRADES[0]!;

/** What a robot of each trade wears before it has anything else. */
export const PLAIN: Readonly<Record<Trade, OutfitId>> = {
  builder: 'hard-hat',
  planner: 'artist',
  reviewer: 'bookworm',
  tester: 'lab-goggles',
  investigator: 'detective',
};

export const ROOFS: Readonly<Record<RoofId, string>> = {
  telescope: 'Telescope',
  awning: 'Shop awning',
  lighthouse: 'Lighthouse',
  bow: 'Gift bow',
  arrows: 'Arrows',
  star: 'Star',
  'crystal-ball': 'Crystal ball',
  bell: 'Bell',
  teacup: 'Teacup',
  headphones: 'Headphones',
  hourglass: 'Hourglass',
  crown: 'Crown',
  balloon: 'Balloon',
  castle: 'Castle',
  book: 'Book',
  pen: 'Pen',
  windmill: 'Windmill',
  rocket: 'Rocket',
  tent: 'Tent',
  coins: 'Coins',
  parcel: 'Parcel',
  fish: 'Fish',
  clapper: 'Clapper',
  camera: 'Camera',
  envelope: 'Envelope',
  phone: 'Phone',
  key: 'Key',
  shield: 'Shield',
  chart: 'Chart',
  paint: 'Paint',
  clock: 'Clock',
  globe: 'Globe',
  speech: 'Speech',
  plug: 'Plug',
  gear: 'Gear',
  map: 'Map',
  trophy: 'Trophy',
  cloud: 'Cloud',
  robot: 'Robot',
  ticket: 'Ticket',
};

const STEPS = [3, 5, 8, 12] as const;

/** What each place gains at 3, 5, 8 and 12 goals, as it is drawn. */
const GROWS: Readonly<Record<PlaceKind, readonly [string, string, string, string]>> = {
  garden: ['it gets a lawn', 'a beehive moves in', 'an arbour goes up', 'the butterflies come'],
  orchard: ['it gets some grass', 'a ladder goes up', 'it gets a fence', 'an apple cart arrives'],
  pond: ['the ducks move in', 'it gets a footbridge', 'the reeds grow', 'somebody brings a boat'],
  market: ['a second stall opens', 'a third stall opens', 'the bunting goes up', 'it gets a grand gate'],
  woods: ['the trees thicken', 'toadstools come up', 'a treehouse goes up', 'an owl moves in'],
  playground: ['it gets a slide', 'it gets a roundabout', 'it gets a climbing frame', 'the big wheel arrives'],
  campsite: ['they light a campfire', 'a second tent goes up', 'a caravan pulls in', 'the fairy lights go up'],
  allotment: ['two more beds go in', 'a shed goes up', 'it gets a greenhouse', 'a giant pumpkin grows'],
  bandstand: ['the chairs come out', 'more chairs come out', 'the music starts', 'the whole band turns up'],
  harbour: ['a boat ties up', 'the crates arrive', 'it gets a crane', 'it gets its own lighthouse'],
};

const isPlace = (thing: ThingKind): thing is PlaceKind => thing in GROWS;

/** What arrives with exactly this many goals. */
export function arrives(thing: ThingKind, count: number): string | null {
  const step = STEPS.findIndex((each) => each === count);
  return step >= 0 && isPlace(thing) ? (GROWS[thing][step] ?? null) : null;
}

const ALONE: readonly MarkKind[] = ['fountain', 'noticeboard', 'signpost'];

/** One sentence on what a thing turns into next. */
export function nextLook(thing: ThingKind, count: number): string {
  if (isPlace(thing)) {
    const next = STEPS.find((step) => step > count);
    return next === undefined
      ? 'It is fully grown. Goals can still join it.'
      : `When ${next} goals have gone into it, ${arrives(thing, next) ?? ''}.`;
  }
  if (count >= 3) return 'It is as grand as it gets. Goals can still join it.';
  return ALONE.some((each) => each === thing)
    ? 'The next goal to join it makes it a little grander.'
    : 'The next goal to join it puts another beside it.';
}
