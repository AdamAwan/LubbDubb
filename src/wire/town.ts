import type { CardFront, OutfitId, RoofId, ThemeId, ThingKind, TownRobot, ToyId, Trade } from '../types.js';

export type { CardFront, MarkKind, OutfitId, PlaceKind, RoofId, ThemeId, ThingKind, ToyId, Trade } from '../types.js';

// → docs/spec/robot-town.md#routes

/** Lit is proven, dark is not clean yet or read badly, curtains is that nothing is watching it. */
export type FloorLight = 'lit' | 'dark' | 'curtains';

export interface TownFloor {
  goal: number;
  title: string;
  built: boolean;
  /** One window for each part, at least one. */
  windows: number;
  light: FloorLight;
  /** One plain sentence for the floor's state. */
  why: string;
  reopened: boolean;
}

export interface TownBuilding {
  feature: number;
  title: string;
  finished: boolean;
  /** Chosen, or the suggestion where nothing was. */
  roof: RoofId;
  roofChosen: boolean;
  /** What LubbDubb suggests, whatever is worn. */
  suggested: RoofId;
  /** Ground floor first: built ones, then the ones still to come. */
  floors: TownFloor[];
}

export interface TownPlaceView {
  thing: ThingKind;
  name: string;
  /** Oldest first. */
  goals: { goal: number; title: string; at: string }[];
}

export type KeeperMood = 'awake' | 'asleep' | 'asking' | 'away';

export interface TownIsland {
  /** `square`, or `module:<name>`. */
  id: string;
  name: string;
  /** Null on the Town Square, which no supervisor keeps. */
  keeper: KeeperMood | null;
  theme: ThemeId;
  /** Finished goals on it: what its coast grows with. */
  goals: number;
  buildings: TownBuilding[];
  places: TownPlaceView[];
}

export interface TownRobotView extends TownRobot {
  /** The goal it is out on now. */
  out: { taskId: string; goal: number; trade: Trade } | null;
  /** Goals it has worked on, newest first. */
  goals: { goal: number; title: string; at: string }[];
}

export interface TownCard {
  goal: number;
  title: string;
  at: string;
  front: CardFront;
  /** `3 – 2` on a match, a count where the front has one. */
  score: string | null;
  /** Who is on the front, in what they wore that day. */
  crew: { name: string; trade: Trade; outfit: OutfitId }[];
  /** The feature, else the island. */
  street: string;
  /** The feature's roof for the stamp; null where it had none. */
  roof: RoofId | null;
  lines: string[];
}

export interface TownPick {
  goal: number;
  title: string;
  finishedAt: string;
  /** When LubbDubb picks for you. */
  until: string;
  offers: { why: 'new' | 'grow' | 'mark'; thing: ThingKind; name: string; count: number }[];
}

export interface TownShop {
  outfits: { id: OutfitId; trade: Trade; name: string; cogs: number; owned: boolean }[];
  themes: { id: ThemeId; name: string; cogs: number; owned: boolean }[];
  toys: {
    owned: { id: ToyId; name: string }[];
    /** The set the next go draws from; null once every set is out. */
    set: { number: number; name: string; left: number; of: number } | null;
    cogs: number;
  };
}

/** `GET /api/town`. */
export interface TownView {
  foundedAt: string;
  cogs: number;
  freeGoes: number;
  /** Finished goals, ever. */
  goals: number;
  /** Goals until the next robot moves in; null once the town is full. */
  nextRobotIn: number | null;
  /** The Town Square first. */
  islands: TownIsland[];
  crew: TownRobotView[];
  /** Newest first. */
  cards: TownCard[];
  picks: TownPick[];
  shop: TownShop;
}

/** What `/api/state` carries: enough for the goal line and the strip on Home. */
export interface TownGlance {
  /** By task id: who is out on it. */
  out: Record<string, { name: string; trade: Trade; outfit: OutfitId }>;
  crew: { name: string; trade: Trade; outfit: OutfitId; out: boolean }[];
  cogs: number;
  freeGoes: number;
  goals: number;
  buildings: number;
  picks: number;
  /** By goal ref, the newest 20: what each earned. None for a goal that finished before the town was founded. */
  paid: Record<string, { cogs: number; freeGo: boolean }>;
}
