// → docs/spec/robot-town.md

export type Trade = 'planner' | 'builder' | 'reviewer' | 'tester' | 'investigator';

export type OutfitId =
  | 'hard-hat'
  | 'miner'
  | 'traffic-cone'
  | 'welder'
  | 'artist'
  | 'paper-boat'
  | 'professor'
  | 'explorer'
  | 'bookworm'
  | 'accountant'
  | 'judge'
  | 'magician'
  | 'lab-goggles'
  | 'crash-test'
  | 'mad-scientist'
  | 'shower-cap'
  | 'detective'
  | 'film-noir'
  | 'fisher'
  | 'night-owl';

export type ThemeId = 'seaside' | 'circuit' | 'giants' | 'moon' | 'undersea' | 'sweets';

export type RoofId =
  | 'telescope'
  | 'awning'
  | 'lighthouse'
  | 'bow'
  | 'arrows'
  | 'star'
  | 'crystal-ball'
  | 'bell'
  | 'teacup'
  | 'headphones'
  | 'hourglass'
  | 'crown'
  | 'balloon'
  | 'castle'
  | 'book'
  | 'pen'
  | 'windmill'
  | 'rocket'
  | 'tent'
  | 'coins'
  | 'parcel'
  | 'fish'
  | 'clapper'
  | 'camera'
  | 'envelope'
  | 'phone'
  | 'key'
  | 'shield'
  | 'chart'
  | 'paint'
  | 'clock'
  | 'globe'
  | 'speech'
  | 'plug'
  | 'gear'
  | 'map'
  | 'trophy'
  | 'cloud'
  | 'robot'
  | 'ticket';

/** Small things that join into one place and change as it grows. */
export type PlaceKind =
  | 'garden'
  | 'orchard'
  | 'pond'
  | 'market'
  | 'woods'
  | 'playground'
  | 'campsite'
  | 'allotment'
  | 'bandstand'
  | 'harbour';

/** Small things that say what their goal was about. */
export type MarkKind =
  | 'postbox'
  | 'phonebox'
  | 'signpost'
  | 'bikes'
  | 'scarecrow'
  | 'lamppost'
  | 'noticeboard'
  | 'statue'
  | 'clock'
  | 'fountain';

export type ThingKind = PlaceKind | MarkKind;

export type CardFront =
  | 'grand-opening'
  | 'found-bug'
  | 'match'
  | 'ghost'
  | 'wish-dry'
  | 'twenty-questions'
  | 'full-speed'
  | 'all-parts'
  | 'night-shift'
  | 'express'
  | 'long-haul'
  | 'hole-in-one'
  | 'no-questions'
  | 'small-mighty'
  | 'greetings';

export type ToyId =
  | 'duck'
  | 'kite'
  | 'gnome'
  | 'flamingo'
  | 'sandcastle'
  | 'beach-ball'
  | 'deckchair'
  | 'parasol'
  | 'ice-cream'
  | 'bunting'
  | 'bucket'
  | 'seagull'
  | 'crab'
  | 'message-bottle'
  | 'windsock'
  | 'pinwheel'
  | 'rubber-ring'
  | 'treasure'
  | 'anchor'
  | 'surfboard'
  | 'disco-ball'
  | 'jukebox'
  | 'telescope'
  | 'space-hopper'
  | 'trampoline'
  | 'skateboard'
  | 'snowman'
  | 'cactus'
  | 'piano'
  | 'drum'
  | 'dinosaur'
  | 'ufo'
  | 'garden-robot'
  | 'giant-chess'
  | 'hot-tub'
  | 'popcorn'
  | 'swing'
  | 'bubble-machine'
  | 'fairy-lights'
  | 'cuckoo-clock';

/** What was true of a goal when it finished, copied because its sources are cleaned up later. */
export interface TownFacts {
  parts: number;
  priority: boolean;
  ciFailures: number;
  sentBack: number;
  questions: number;
  foundCause: boolean;
  agentDied: boolean;
  startedAt: string | null;
}

/** One finished goal. Written once, never rewritten. */
export interface TownGoal {
  ref: string;
  number: number;
  title: string;
  finishedAt: string;
  /** 0 for a goal that finished before the town was founded. */
  cogs: number;
  freeGo: boolean;
  facts: TownFacts;
}

/** A postcard as it was sent: never worked out again, so a later change cannot rewrite it. */
export interface SentCard {
  front: CardFront;
  score: string | null;
  crew: { name: string; trade: Trade; outfit: OutfitId }[];
  lines: string[];
}

export interface TownThing {
  ref: string;
  thing: ThingKind;
  by: 'you' | 'town';
  at: string;
}

export interface TownRobot {
  id: number;
  name: string;
  trade: Trade;
  outfit: OutfitId;
  joinedAt: string;
}

export interface TownJob {
  taskId: string;
  robot: number;
  goal: string;
  trade: Trade;
  startedAt: string;
  endedAt: string | null;
}

export type TownBuyKind = 'outfit' | 'toy' | 'theme';

export interface TownBuy {
  kind: TownBuyKind;
  item: OutfitId | ToyId | ThemeId;
  cogs: number;
  free: boolean;
  at: string;
}
