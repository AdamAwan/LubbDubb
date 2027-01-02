import type { FloorLight, OutfitId, RoofId, Trade } from '../../types.js';

// → docs/spec/robot-town.md#the-drawings

/**
 * SVG markup, built only from this directory's own code. It never holds text that came from outside
 * (a title, a name): those are drawn by React beside it, so nothing here needs escaping.
 */
export type Art = string;

/** Art standing on the point (0, 0), which is the middle of its foot. */
export interface Standing {
  art: Art;
  width: number;
  height: number;
}

export interface Dressed {
  trade: Trade;
  outfit: OutfitId;
}

export type Pose = 'stand' | 'walk' | 'cheer' | 'sleep' | 'work';

/** `planned` is the dashed outline of a goal still to come. */
export interface FloorLook {
  windows: number;
  light: FloorLight | 'planned';
  scaffold: boolean;
}

export interface BuildingLook {
  /** The feature's number: everything that varies comes from it, so a feature always looks the same. */
  seed: number;
  floors: FloorLook[];
  /** Null while the feature is not finished: no roof, and a crane. */
  roof: RoofId | null;
  /** `walls` is a house; `robots` is a stack of robots, a head for each floor and an eye for each window. */
  style: 'walls' | 'robots';
}
