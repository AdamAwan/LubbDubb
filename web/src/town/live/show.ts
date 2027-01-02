import type { TownView } from '../../types.js';
import type { Camera } from '../camera.js';
import { standing } from '../IslandScene.js';
import type { TownPlan } from '../plan.js';
import { castOf, type Brush, type Cast, type Part, type Placing } from './cast.js';
import { Crowd } from './crowd.js';
import { groundsOf } from './grounds.js';
import { Pictures, type Sheet } from './pictures.js';
import type { Sprite } from './sprites.js';
import type { Surface } from './surface.js';

// → docs/spec/robot-town.md#the-lively-town

/** The part of the canvas that is drawn, in the page's pixels. */
export interface Window {
  left: number;
  top: number;
  width: number;
  height: number;
}

const FRAME_MS = 1000 / 30;
/** How long before a frame is due it starts waiting for the screen. */
const SETTLE_MS = 12;
const GLIDE_MS = 700;
/** A frame that takes longer than this, on average, costs more than a decoration may. */
const DEAR_MS = 14;
const TRIED = 90;

const ease = (at: number): number => (at < 0.5 ? 4 * at ** 3 : 1 - (2 - 2 * at) ** 3 / 2);
const half = (value: number): number => Math.round(value * 2) / 2;

interface Listeners {
  /** Every picture for what is in view is drawn. */
  onReady: () => void;
  /** It cannot go on, and the still drawing has to. */
  onFail: (why: unknown) => void;
}

/** What follows the thing that is picked out. */
interface Marks {
  /** Goes at its foot. */
  label: HTMLElement | null;
  /** Goes round it. */
  ring: HTMLElement | null;
}

interface Seen {
  part: Part;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Runs the town on one canvas: what is where, where the camera is, and when to draw. It knows nothing of the page. */
export class Show {
  private readonly pictures: Pictures;
  private cast: Cast = { under: [], on: [], over: [] };
  private crowd: Crowd | null = null;
  private camera: Camera | null = null;
  private target: Camera | null = null;
  private glide: { from: Camera; began: number } | null = null;
  private window: Window = { left: 0, top: 0, width: 1, height: 1 };
  private dpr = 1;
  private far = true;
  private playing = false;
  private dirty = true;
  /** 0 while it is stopped. */
  private timer = 0;
  private pause: ReturnType<typeof setTimeout> | undefined;
  private last = 0;
  private time = 0;
  private told = false;
  private cost = { spent: 0, frames: 0 };
  private seen: Seen[] = [];
  private lit: string | null = null;
  private marks: Marks = { label: null, ring: null };

  constructor(
    private readonly surface: Surface,
    private readonly canvas: HTMLCanvasElement,
    private readonly listeners: Listeners,
  ) {
    this.pictures = new Pictures(surface, listeners.onFail);
  }

  set(plan: TownPlan, town: TownView): void {
    const stands = plan.islands.map((each) => standing(each, town.cards, town.goals));
    const { grounds, ways, homes } = groundsOf(plan, stands);
    this.crowd = new Crowd(grounds, ways, homes, Math.random, this.crowd);
    this.cast = castOf(plan, stands, this.crowd);
    this.wake();
  }

  aim(camera: Camera, far: boolean, glide: boolean): void {
    this.far = far;
    this.glide = glide && this.camera !== null ? { from: this.camera, began: performance.now() } : null;
    if (this.glide === null) this.camera = camera;
    this.target = camera;
    this.wake();
  }

  /** Moves the canvas over the part of the town in view. */
  look(window: Window, dpr: number): void {
    const { left, top, width, height } = window;
    const sized = width !== this.window.width || height !== this.window.height || dpr !== this.dpr;
    this.window = window;
    this.dpr = dpr;
    if (sized) {
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
      this.surface.size(this.canvas.width, this.canvas.height);
    }
    Object.assign(this.canvas.style, {
      left: `${String(left)}px`,
      top: `${String(top)}px`,
      width: `${String(width)}px`,
      height: `${String(height)}px`,
    });
    this.dirty = true;
    this.paint();
    this.wake();
  }

  play(playing: boolean): void {
    this.playing = playing;
    this.wake();
  }

  /** Picks one thing out, and keeps these with it. */
  point(name: string | null, marks: Marks): void {
    this.lit = name;
    this.marks = marks;
    this.wake();
  }

  /** The name of the robot at a point on the canvas, where nothing stands in front of it. */
  robotAt(x: number, y: number): string | null {
    const inside = [...this.seen].reverse().find(({ part, ...box }) => {
      const walks = part.name !== null && /\/r\d+$/.test(part.name);
      const aside = box.width * (walks ? 0.2 : 0.14);
      return x > box.x + aside && x < box.x + box.width - aside && y > box.y && y < box.y + box.height;
    });
    const name = inside?.part.name ?? null;
    return name !== null && this.crowd?.walkers.some(({ id }) => name.endsWith(`/r${String(id)}`)) === true
      ? name
      : null;
  }

  end(): void {
    clearTimeout(this.pause);
    cancelAnimationFrame(this.timer);
    this.playing = false;
    this.timer = -1;
    this.pictures.end();
    this.surface.end();
  }

  private wake(): void {
    this.dirty = true;
    if (this.timer === 0) this.timer = requestAnimationFrame(this.tick);
  }

  /** The next frame, without waking the page for the ones in between. */
  private soon(): void {
    const next = (): void => {
      this.timer = requestAnimationFrame(this.tick);
    };
    if (this.glide !== null) return next();
    this.timer = -1;
    this.pause = setTimeout(next, FRAME_MS - SETTLE_MS);
  }

  private readonly tick = (now: number): void => {
    this.timer = 0;
    const gone = now - this.last;
    if (this.glide !== null || gone > FRAME_MS - 3) {
      this.last = now;
      const began = performance.now();
      if (this.playing) {
        const seconds = Math.min(0.1, gone / 1000);
        this.time += seconds;
        this.crowd?.step(seconds);
      }
      this.move(now);
      this.dirty = false;
      this.paint();
      this.pictures.next(this.glide !== null, this.told ? 1 : 3);
      this.weigh(performance.now() - began);
    }
    const more = this.playing || this.glide !== null || this.dirty || !this.pictures.ready;
    if (more && this.timer === 0) this.soon();
  };

  private move(now: number): void {
    const { glide, target } = this;
    if (glide === null || target === null) return;
    const at = Math.min(1, (now - glide.began) / GLIDE_MS);
    const between = (from: number, to: number): number => from + (to - from) * ease(at);
    this.camera = {
      ...target,
      scale: between(glide.from.scale, target.scale),
      x: between(glide.from.x, target.x),
      y: between(glide.from.y, target.y),
    };
    if (at < 1) return;
    this.camera = target;
    this.glide = null;
  }

  private weigh(spent: number): void {
    if (!this.pictures.ready) {
      this.cost = { spent: 0, frames: 0 };
      return;
    }
    if (!this.told) {
      this.told = true;
      this.listeners.onReady();
    }
    this.cost = { spent: this.cost.spent + spent, frames: this.cost.frames + 1 };
    if (this.cost.frames < TRIED) return;
    const each = this.cost.spent / this.cost.frames;
    this.cost = { spent: 0, frames: 0 };
    if (each > DEAR_MS) this.listeners.onFail(new Error(`the town took ${each.toFixed(0)}ms to draw a frame`));
  }

  private paint(): void {
    if (this.camera === null) return;
    this.seen = [];
    const { under, on, over } = this.cast;
    const inOrder = on.map((part) => ({ part, depth: part.depth() })).sort((a, b) => a.depth - b.depth);
    for (const part of [...under, ...inOrder.map(({ part }) => part), ...over]) this.draw(part);
    this.surface.flush();
    const lit = this.lit === null ? undefined : this.seen.filter(({ part }) => part.name === this.lit).at(-1);
    if (lit === undefined) return;
    const { label, ring } = this.marks;
    const put = (x: number, y: number): string => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    if (label !== null) label.style.transform = `${put(lit.x + lit.width / 2, lit.y + lit.height)} translateX(-50%)`;
    if (ring === null) return;
    ring.style.transform = put(lit.x, lit.y);
    ring.style.width = `${lit.width.toFixed(0)}px`;
    ring.style.height = `${lit.height.toFixed(0)}px`;
  }

  private draw(part: Part): void {
    const grown = part.name !== null && part.name === this.lit ? 1.06 : 1;
    const brush: Brush = {
      time: this.time,
      far: this.far,
      prepare: (sprite, at) => this.sheetOf(sprite, at),
      put: (sprite, at) => this.put(part, sprite, { ...at, scale: at.scale * grown }),
    };
    part.draw(brush);
  }

  /** Whether any of it is on the canvas with the camera there. */
  private inView({ scale, x, y }: Camera, sprite: Sprite, at: Placing): boolean {
    const box = this.pictures.boxOf(sprite);
    const { left, top, width, height } = this.window;
    const size = at.scale * scale;
    const [px, py] = [at.x * scale + x - left, at.y * scale + y - top];
    const reach = Math.max(-box.x, box.x + box.width) * size;
    return px + reach > 0 && px - reach < width && py + (box.y + box.height) * size > 0 && py + box.y * size < height;
  }

  /** Its picture, where any of it is in view or will be once the camera has stopped. */
  private sheetOf(sprite: Sprite, at: Placing): Sheet | null {
    const { camera, target, dpr } = this;
    if (camera === null || target === null) return null;
    const wanted = this.inView(target, sprite, at);
    if (!wanted && !this.inView(camera, sprite, at)) return null;
    return this.pictures.get(sprite, at.scale * target.scale * dpr, wanted);
  }

  private put(part: Part, sprite: Sprite, at: Placing): void {
    const { camera, dpr } = this;
    if (camera === null) return;
    const sheet = this.sheetOf(sprite, at);
    if (sheet === null) return;
    const { x, y, width, height } = sheet.box;
    const size = at.scale * camera.scale * dpr;
    const [flip, tall, turn, frame] = [at.flip === true ? -1 : 1, at.tall ?? 1, at.turn ?? 0, at.frame ?? 0];
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const [ox, oy] = [
      half((at.x * camera.scale + camera.x - this.window.left) * dpr),
      half((at.y * camera.scale + camera.y - this.window.top) * dpr),
    ];
    const to = (u: number, v: number): [number, number] => {
      const [a, b] = [u * size * flip, v * size * tall];
      return [cos * a - sin * b, sin * a + cos * b];
    };
    const [cornerX, cornerY] = to(x, y);
    const i = Math.floor(frame) % sheet.count;
    this.surface.put({
      held: sheet,
      part: [
        (i % sheet.across) / sheet.across,
        Math.floor(i / sheet.across) / sheet.rows,
        1 / sheet.across,
        1 / sheet.rows,
      ],
      origin: [ox + cornerX, oy + cornerY],
      across: to(width, 0),
      down: to(0, height),
      alpha: at.alpha ?? 1,
    });
    if (part.name === null) return;
    const wide = (width * size) / dpr;
    const left = (ox + Math.min(x * flip, (x + width) * flip) * size) / dpr + this.window.left;
    this.seen.push({
      part,
      x: left,
      y: (oy + y * size) / dpr + this.window.top,
      width: wide,
      height: (height * size) / dpr,
    });
  }
}
