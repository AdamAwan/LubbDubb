import type { Point } from '../art/rig.js';
import { bendsOf, landings, shoreward, type MapIsland } from '../layout.js';

// → docs/spec/robot-town.md#the-lively-town

/** Ground a robot walks round, as an ellipse in the island's own coordinates. */
export interface Block {
  x: number;
  y: number;
  a: number;
  b: number;
  /** How far up it hides what is behind it. */
  tall: number;
}

export interface Ground {
  at: MapIsland;
  seed: number;
  /** How big a robot is drawn here. */
  scale: number;
  blocks: readonly Block[];
}

/** A bridge that can be walked, from one ground to another by their places in the list. */
export interface Way {
  from: number;
  to: number;
  at: (along: number) => Point;
  length: number;
}

export interface Home {
  id: number;
  ground: number;
  /** In the map's coordinates. */
  x: number;
  y: number;
  scale: number;
}

type Mood = 'stand' | 'walk' | 'work' | 'cheer';

interface Leg {
  at: (along: number) => Point;
  length: number;
  /** The ground it is on once this leg is walked. */
  to: number;
}

export interface Walker extends Home {
  mood: Mood;
  facing: 1 | -1;
  /** So that no two do the same thing together. */
  phase: number;
  /** When it next decides what to do. */
  until: number;
  waited: number;
  legs: Leg[];
  along: number;
  way: Way | null;
}

const SPEED = 62;
const INLAND = 0.88;
const TURN = Math.PI * 2;
/** How near two robots may stand, across and down, for one drawn at full size. */
const APART = { across: 96, down: 78 };
/** How much further apart than that they choose to stand. */
const ROOMY = 1.5;
const PATIENCE = 0.5;

/** Under 1, they are touching. */
export function between(one: Home, other: Home): number {
  const size = (one.scale + other.scale) / 2;
  return Math.hypot((one.x - other.x) / (APART.across * size), (one.y - other.y) / (APART.down * size));
}

export function wayBetween(from: number, to: number, one: MapIsland, other: MapIsland): Way {
  const { start, end } = landings(one, other);
  const [out, back] = bendsOf({ start, end });
  const at = (u: number): Point => {
    const v = 1 - u;
    const on = (d: 0 | 1): number =>
      v ** 3 * start.at[d] + 3 * v * v * u * out[d] + 3 * v * u * u * back[d] + u ** 3 * end.at[d];
    return [on(0), on(1)];
  };
  return { from, to, at, length: Math.hypot(end.at[0] - start.at[0], end.at[1] - start.at[1]) * 1.15 };
}

const straight = (from: Point, to: Point, ground: number): Leg => ({
  at: (u) => [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u],
  length: Math.hypot(to[0] - from[0], to[1] - from[1]),
  to: ground,
});

/** The robots at home, and where each has wandered to. It draws nothing. `random` gives 0 to 1. */
export class Crowd {
  walkers: readonly Walker[] = [];
  private now = 0;

  constructor(
    readonly grounds: readonly Ground[],
    private readonly ways: readonly Way[],
    homes: readonly Home[],
    private readonly random: () => number,
    before: Crowd | null = null,
  ) {
    const same = before !== null && JSON.stringify(before.grounds) === JSON.stringify(grounds);
    this.now = before?.now ?? 0;
    this.walkers = homes.map((home) => {
      const was = same ? before.walkers.find((each) => each.id === home.id) : undefined;
      return was ?? { ...home, ...this.idle(), facing: random() < 0.5 ? 1 : -1, phase: random() * 9 };
    });
  }

  private idle(): Omit<Walker, keyof Home | 'facing' | 'phase'> {
    return { mood: 'stand', until: this.now + this.random() * 5, waited: 0, legs: [], along: 0, way: null };
  }

  /** Whether a robot could stand here, leaving out the other robots. */
  open(ground: number, [x, y]: Point, edge = INLAND): boolean {
    const on = this.grounds[ground];
    if (on === undefined) return false;
    const [u, v] = [x - on.at.x, y - on.at.y];
    return (
      shoreward({ seed: on.seed, rx: on.at.rx, ry: on.at.ry }, u, v) < edge &&
      on.blocks.every(({ x: bx, y: by, a, b }) => ((u - bx) / a) ** 2 + ((v - by) / b) ** 2 > 1)
    );
  }

  /** A straight walk with nothing in it, past whatever it may be standing against to begin with. */
  private clear(me: Walker, ground: number, from: Point, to: Point, edge = INLAND): boolean {
    const steps = Math.max(6, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 2));
    const standing = this.walkers.filter((other) => other !== me && other.mood !== 'walk');
    let left = this.open(ground, from, edge);
    for (let i = 1; i <= steps; i++) {
      const at: Point = [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps];
      const open = this.open(ground, at, edge);
      if (!open && (left || i > steps / 2)) return false;
      left ||= open;
      const here = { ...me, x: at[0], y: at[1] };
      if (standing.some((other) => between(here, other) < 1 && between(here, other) < between(me, other))) return false;
    }
    return true;
  }

  /** Whether nothing would stand in front of a robot here. They walk behind things, and stop there only on the way out. */
  inSight(ground: number, [x, y]: Point): boolean {
    const on = this.grounds[ground];
    if (on === undefined) return false;
    const [u, v] = [x - on.at.x, y - on.at.y];
    return on.blocks.every((block) => {
      const behind = block.y - v;
      return behind < 0 || behind > block.tall || Math.abs(u - block.x) > block.a + 20 * on.scale;
    });
  }

  private roomAt(me: Walker, ground: number, x: number, y: number): boolean {
    if (!this.inSight(ground, [x, y]) && this.inSight(me.ground, [me.x, me.y])) return false;
    return this.walkers.every((other) => {
      if (other === me) return true;
      const end = other.legs.at(-1)?.at(1);
      const going = end === undefined ? other : { ...other, x: end[0], y: end[1] };
      const here = { ...me, x, y };
      return between(here, other) > ROOMY && between(here, going) > ROOMY;
    });
  }

  private near([x, y]: Point, most: number): Point {
    const [angle, far] = [this.random() * TURN, 50 + this.random() * most];
    return [x + Math.cos(angle) * far, y + Math.sin(angle) * far * 0.55];
  }

  /** Straight there, or round one corner. */
  private stroll(me: Walker): Leg[] | null {
    const { ground } = me;
    const here: Point = [me.x, me.y];
    for (let i = 0; i < 40; i++) {
      const to = this.near(here, 190);
      if (!this.open(ground, to) || !this.roomAt(me, ground, ...to)) continue;
      if (this.clear(me, ground, here, to)) return [straight(here, to, ground)];
      const corner = this.near(here, 110);
      if (this.open(ground, corner) && this.clear(me, ground, here, corner) && this.clear(me, ground, corner, to))
        return [straight(here, corner, ground), straight(corner, to, ground)];
    }
    return null;
  }

  /** Over a bridge that nobody else is on. */
  private cross(me: Walker): Leg[] | null {
    const ways = this.ways.filter(
      (way) => (way.from === me.ground || way.to === me.ground) && this.walkers.every((other) => other.way !== way),
    );
    const way = ways[Math.floor(this.random() * ways.length)];
    if (way === undefined) return null;
    const forward = way.from === me.ground;
    const ground = forward ? way.to : way.from;
    const over = this.grounds[ground];
    const at: Way['at'] = forward ? way.at : (u) => way.at(1 - u);
    const [start, end] = [at(0), at(1)];
    if (over === undefined || !this.clear(me, me.ground, [me.x, me.y], start, 1.1)) return null;
    for (let i = 0; i < 12; i++) {
      const [deep, aside] = [0.25 + this.random() * 0.4, (this.random() - 0.5) * over.at.rx * 0.7];
      const to: Point = [end[0] + (over.at.x - end[0]) * deep + aside, end[1] + (over.at.y - end[1]) * deep];
      if (!this.open(ground, to) || !this.roomAt(me, ground, ...to) || !this.clear(me, ground, end, to, 1.1)) continue;
      me.way = way;
      return [
        straight([me.x, me.y], start, me.ground),
        { at, length: way.length, to: ground },
        straight(end, to, ground),
      ];
    }
    return null;
  }

  private decide(me: Walker): void {
    const chance = this.random();
    me.way = null;
    const legs = chance < 0.14 ? this.cross(me) : chance < 0.62 ? this.stroll(me) : null;
    me.waited = 0;
    me.along = 0;
    me.legs = legs ?? [];
    me.mood = legs !== null ? 'walk' : chance < 0.8 ? 'work' : chance < 0.88 ? 'cheer' : 'stand';
    me.until = this.now + (me.mood === 'cheer' ? 1.5 : 2.5 + this.random() * 4);
  }

  private walk(me: Walker, seconds: number): void {
    const leg = me.legs[0];
    if (leg === undefined) return;
    const along = Math.min(1, me.along + (seconds * SPEED * Math.sqrt(me.scale)) / Math.max(1, leg.length));
    const [x, y] = leg.at(along);
    const next = { ...me, x, y };
    const blocked = this.walkers.some(
      (other) => other !== me && between(next, other) < 1 && between(next, other) < between(me, other),
    );
    if (blocked) {
      me.waited += seconds;
      if (me.waited > PATIENCE + (me.id % 5) * 0.2 && me.way === null) this.decide(me);
      return;
    }
    me.waited = 0;
    if (Math.abs(x - me.x) > 0.02) me.facing = x > me.x ? 1 : -1;
    Object.assign(me, { x, y, along });
    if (along < 1) return;
    me.ground = leg.to;
    me.along = 0;
    me.legs.shift();
    if (me.legs.length > 0) return;
    me.way = null;
    me.mood = 'stand';
    me.until = this.now + 0.6 + this.random() * 3;
  }

  step(seconds: number): void {
    this.now += seconds;
    for (const me of this.walkers) {
      const size = this.grounds[me.legs.at(-1)?.to ?? me.ground]?.scale ?? me.scale;
      me.scale += (size - me.scale) * Math.min(1, seconds * 0.8);
      if (me.mood === 'walk') this.walk(me, seconds);
      else if (this.now > me.until) this.decide(me);
    }
  }
}
