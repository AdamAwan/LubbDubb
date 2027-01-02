import type { Held, Surface } from './surface.js';
import type { Sprite } from './sprites.js';

// → docs/spec/robot-town.md#the-lively-town

/** A sprite's frames in one picture, and where its first lies in the sprite's own units. */
export interface Sheet extends Held {
  across: number;
  rows: number;
  count: number;
  /** How much of its cell a frame fills. */
  box: { x: number; y: number; width: number; height: number };
  used: number;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const NS = 'http://www.w3.org/2000/svg';
const KEEP_BYTES = 160e6;
/** Sizes go up in steps, so that two nearly the same share a picture. */
const STEP = 1 / 3;

const stepped = (size: number): number => 2 ** (Math.ceil(Math.log2(size) / STEP - 0.01) * STEP);

/** The rules that say what each moving part turns about, off the page's own style sheet. */
function pivots(): string {
  const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
  const ours = rules.filter((rule) => rule instanceof CSSStyleRule && /^\.tw-(?!still)/.test(rule.selectorText));
  return `${ours.map((rule) => rule.cssText).join('')}[class*="tw-"]{animation:none!important}`;
}

const scoped = (css: string, i: number): string => css.replace(/\.tw-/g, `.f${String(i)} .tw-`);

/** Draws each sprite once at the size it is shown, when it is first asked for, and keeps it while there is room. */
export class Pictures {
  private readonly sheets = new Map<string, Map<number, Sheet>>();
  private readonly boxes = new Map<string, Box>();
  private wanted = new Map<string, { sprite: Sprite; size: number; bare: boolean }>();
  private readonly making = new Set<string>();
  private readonly css = pivots();
  private readonly font = getComputedStyle(document.body).fontFamily.replace(/"/g, "'");
  /** Measured in a tree of its own, so that the page's styles are not all read again each time. */
  private readonly corner = document.createElement('div');
  private readonly probe = document.createElementNS(NS, 'svg');
  private bytes = 0;
  private turn = 0;
  private ended = false;

  constructor(
    private readonly surface: Surface,
    private readonly onFail: (err: unknown) => void,
  ) {
    this.corner.className = 'town-probe';
    this.corner.attachShadow({ mode: 'open' }).append(this.probe);
    document.body.append(this.corner);
  }

  /** Whether everything asked for in the last frame is ready. */
  get ready(): boolean {
    return this.wanted.size === 0 && this.making.size === 0;
  }

  boxOf({ key, art, pad }: Sprite): Box {
    const had = this.boxes.get(key);
    if (had !== undefined) return had;
    this.probe.innerHTML = `<g>${art}</g>`;
    const { x, y, width, height } = (this.probe.firstChild as SVGGElement).getBBox();
    this.probe.innerHTML = '';
    const box = { x: x - pad, y: y - pad, width: width + pad * 2, height: height + pad * 2 };
    this.boxes.set(key, box);
    return box;
  }

  /** The sprite at this many pixels to a unit, or the sharpest there is. `ask` has the right size drawn for next time. */
  get(sprite: Sprite, size: number, ask: boolean): Sheet | null {
    const step = stepped(size);
    const sizes = this.sheets.get(sprite.key);
    const exact = sizes?.get(step);
    const sheet = exact ?? [...(sizes ?? [])].sort(([a], [b]) => b - a)[0]?.[1] ?? null;
    if (exact === undefined && ask)
      this.wanted.set(`${String(step)} ${sprite.key}`, { sprite, size: step, bare: sheet === null });
    if (sheet !== null) sheet.used = this.turn;
    return sheet;
  }

  /** Starts on what the last frame asked for and had to do without. In a `hurry` it is only what has no picture at all. */
  next(hurry: boolean, atOnce: number): void {
    this.turn += 1;
    for (const [name, { sprite, size, bare }] of this.wanted) {
      if (this.making.size >= atOnce) break;
      if (this.making.has(name) || (hurry && !bare)) continue;
      this.making.add(name);
      this.make(sprite, size)
        .catch(this.onFail)
        .finally(() => this.making.delete(name));
    }
    this.wanted = new Map();
    if (this.bytes > KEEP_BYTES) this.tidy();
  }

  private tidy(): void {
    const all = [...this.sheets].flatMap(([key, sizes]) => [...sizes].map(([size, sheet]) => ({ key, size, sheet })));
    for (const { key, size, sheet } of all.sort((a, b) => a.sheet.used - b.sheet.used)) {
      if (this.bytes < KEEP_BYTES * 0.8 || sheet.used > this.turn - 30) return;
      this.sheets.get(key)?.delete(size);
      this.surface.drop(sheet);
      this.bytes -= sheet.bytes;
    }
  }

  private async make(sprite: Sprite, size: number): Promise<void> {
    const box = this.boxOf(sprite);
    const poses = sprite.frames.length === 0 ? [''] : sprite.frames;
    const across = Math.ceil(Math.sqrt((poses.length * box.height) / box.width));
    const columns = Math.max(1, Math.min(poses.length, across));
    const rows = Math.ceil(poses.length / columns);
    const fits = Math.min(size, (this.surface.widest - 2) / Math.max(columns * box.width, rows * box.height));
    const [wide, high] = [Math.ceil(box.width * fits), Math.ceil(box.height * fits)];
    const cells = poses.map((_, i) => {
      const [x, y] = [(i % columns) * wide, Math.floor(i / columns) * high];
      const view = `${box.x} ${box.y} ${wide / fits} ${high / fits}`;
      return `<svg x="${x}" y="${y}" width="${wide}" height="${high}" viewBox="${view}"><g class="f${i}">${sprite.art}</g></svg>`;
    });
    const [width, height] = [wide * columns, high * rows];
    const style = `${this.css}${poses.map(scoped).join('')}`;
    const markup = `<svg xmlns="${NS}" width="${width}" height="${height}" font-family="${this.font}"><style>${style}</style>${cells.join('')}</svg>`;
    const image = new Image(width, height);
    image.src = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
    await image.decode().finally(() => URL.revokeObjectURL(image.src));
    const flat = new OffscreenCanvas(width, height);
    flat.getContext('2d')?.drawImage(image, 0, 0);
    if (this.ended) return;
    const held = this.surface.hold(flat, width, height);
    this.bytes += held.bytes;
    const drawn = { x: box.x, y: box.y, width: wide / fits, height: high / fits };
    const sizes = this.sheets.get(sprite.key) ?? new Map<number, Sheet>();
    sizes.set(size, { ...held, across: columns, rows, count: poses.length, box: drawn, used: this.turn });
    this.sheets.set(sprite.key, sizes);
  }

  end(): void {
    this.ended = true;
    this.corner.remove();
  }
}
