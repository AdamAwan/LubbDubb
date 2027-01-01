import { useEffect, useRef, type JSX, type RefObject } from 'react';

// → docs/spec/needs-you.md#celebrations

/** When the party's robot reaches the end of its track. */
export const RIDE_MS = 2100;

export const still = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const COLOURS = ['--accent', '--amber', '--green', '--blue', '--violet', '--feat-1'];
const PIECES = 90;
const LIFE_S = 2.8;

interface Piece {
  vx: number;
  vy: number;
  turn: number;
  spin: number;
  w: number;
  h: number;
  colour: string;
}

function pieces(): Piece[] {
  const style = getComputedStyle(document.documentElement);
  const colours = COLOURS.map((name) => style.getPropertyValue(name).trim());
  return Array.from({ length: PIECES }, (_, i) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
    const speed = 160 + Math.random() * 420;
    return {
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      turn: Math.random() * 6,
      spin: (Math.random() - 0.5) * 14,
      w: 5 + Math.random() * 5,
      h: 4 + Math.random() * 4,
      colour: colours[i % colours.length] ?? '',
    };
  });
}

function draw(g: CanvasRenderingContext2D, all: readonly Piece[], x: number, y: number, t: number): void {
  const glide = (1 - Math.exp(-1.8 * t)) / 1.8;
  g.globalAlpha = Math.min(1, (LIFE_S - t) * 1.5);
  for (const p of all) {
    g.save();
    g.translate(x + p.vx * glide, y + p.vy * glide + 140 * t * t);
    g.rotate(p.turn + p.spin * t);
    g.scale(1, Math.cos(p.spin * t * 1.3));
    g.fillStyle = p.colour;
    g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    g.restore();
  }
}

/** One burst over the whole window from the middle of `from`, when it mounts. */
export function Confetti({ from }: { from: RefObject<HTMLElement | null> }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext('2d') ?? null;
    const box = from.current?.getBoundingClientRect();
    if (el === null || g === null || box === undefined) return;
    const scale = window.devicePixelRatio;
    el.width = window.innerWidth * scale;
    el.height = window.innerHeight * scale;
    const all = pieces();
    let start: number | null = null;
    let frame = 0;
    const tick = (now: number): void => {
      start ??= now;
      const t = (now - start) / 1000;
      g.setTransform(scale, 0, 0, scale, 0, 0);
      g.clearRect(0, 0, window.innerWidth, window.innerHeight);
      if (t >= LIFE_S) return;
      draw(g, all, box.left + box.width / 2, box.top + box.height / 2, t);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [from]);
  return <canvas ref={canvas} className="cn-party-confetti" aria-hidden="true" />;
}
