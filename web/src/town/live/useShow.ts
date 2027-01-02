import { useEffect, useEffectEvent, useState, type RefObject } from 'react';
import type { Camera } from '../camera.js';
import { Show, type Window } from './show.js';
import { Surface } from './surface.js';

// → docs/spec/robot-town.md#the-lively-town

/** `no` is for good: there is no graphics card here, or it was too much for it. */
export type LiveState = 'getting ready' | 'live' | 'no';

const SHARPEST = 2;
/** How much more than is in view is drawn, so that scrolling does not show an edge. */
const SPARE = 240;
const FADE_MS = 400;

/** What of the town is on the screen, and a little round it. Null while none is. */
function inSight(canvas: HTMLElement, stage: HTMLElement): Window | null {
  const [all, seen] = [canvas.getBoundingClientRect(), stage.getBoundingClientRect()];
  const left = Math.max(all.left, seen.left, 0);
  const top = Math.max(all.top, seen.top, 0);
  const right = Math.min(all.right, seen.right, window.innerWidth);
  const bottom = Math.min(all.bottom, seen.bottom, window.innerHeight);
  return right <= left || bottom <= top
    ? null
    : { left: left - all.left, top: top - all.top, width: right - left, height: bottom - top };
}

const covers = (one: Window, other: Window): boolean =>
  one.left <= other.left &&
  one.top <= other.top &&
  one.left + one.width >= other.left + other.width &&
  one.top + one.height >= other.top + other.height;

/** The window to draw for what is in sight: always the same size, so that scrolling draws nothing afresh. */
export function windowOn(
  sight: Window,
  whole: { width: number; height: number },
  screen: { width: number; height: number },
): Window {
  const width = Math.min(whole.width, screen.width + SPARE);
  const height = Math.min(whole.height, screen.height + SPARE);
  const middle = (from: number, size: number, drawn: number, all: number): number =>
    Math.round(Math.max(0, Math.min(all - drawn, from + size / 2 - drawn / 2)));
  return {
    left: middle(sight.left, sight.width, width, whole.width),
    top: middle(sight.top, sight.height, height, whole.height),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/** A show on a canvas of its own in `layer`. A canvas that has been used cannot be started again, so each gets a new one. */
export function useShow(
  layer: RefObject<HTMLElement | null>,
  onState: (state: LiveState) => void,
): { show: Show | null; ready: boolean } {
  const [show, setShow] = useState<Show | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const canvas = document.createElement('canvas');
    const surface = Surface.on(canvas);
    if (surface === null) return onState('no');
    onState('getting ready');
    setReady(false);
    layer.current?.append(canvas);
    const onFail = (why: unknown): void => {
      console.warn('The lively town stopped, and the still one took over.', why);
      onState('no');
    };
    const made = new Show(surface, canvas, { onReady: () => setReady(true), onFail });
    const lost = (): void => onFail('the graphics card was lost');
    canvas.addEventListener('webglcontextlost', lost);
    setShow(made);
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      made.end();
      canvas.remove();
    };
  }, [layer, onState]);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => onState('live'), FADE_MS);
    return () => clearTimeout(timer);
  }, [ready, onState]);
  return { show, ready };
}

/** Keeps the canvas over the part of the town that is on the screen, as it is scrolled. */
export function useSight(
  show: Show | null,
  layer: RefObject<HTMLElement | null>,
  stage: RefObject<HTMLElement | null>,
  { width, height }: Camera,
): void {
  useEffect(() => {
    const [all, around] = [layer.current, stage.current];
    if (show === null || all === null || around === null) return;
    let drawn: Window | null = null;
    const follow = (): void => {
      const sight = inSight(all, around);
      if (sight === null) return;
      const next = windowOn(sight, { width, height }, { width: around.clientWidth, height: window.innerHeight });
      if (drawn !== null && covers(drawn, sight) && drawn.width === next.width && drawn.height === next.height) return;
      drawn = next;
      show.look(next, Math.min(SHARPEST, window.devicePixelRatio));
    };
    follow();
    window.addEventListener('scroll', follow, { capture: true, passive: true });
    window.addEventListener('resize', follow);
    return () => {
      window.removeEventListener('scroll', follow, { capture: true });
      window.removeEventListener('resize', follow);
    };
  }, [show, layer, stage, width, height]);
}

const NOTHING = { pointed: null, focused: false };

const standsIn = (el: EventTarget | null, find: (el: Element) => Element | null): string | null =>
  (el instanceof Element ? find(el) : null)?.getAttribute('data-stands') ?? null;

/** The name of what is pointed at or has the keyboard. A robot is found where it has walked to, and pressed there. */
export function usePointed(
  show: Show | null,
  layer: RefObject<HTMLElement | null>,
  onRobot: (id: number) => void,
): { pointed: string | null; focused: boolean } {
  const [{ pointed, focused }, set] = useState<{ pointed: string | null; focused: boolean }>(NOTHING);
  const robotUnder = useEffectEvent((event: MouseEvent): string | null => {
    const box = layer.current?.getBoundingClientRect();
    return box === undefined ? null : (show?.robotAt(event.clientX - box.left, event.clientY - box.top) ?? null);
  });
  const press = useEffectEvent((event: MouseEvent): void => {
    const name = robotUnder(event);
    if (name === null || event.detail === 0) return;
    event.stopPropagation();
    onRobot(Number(name.split('/r').at(-1)));
  });
  const over = useEffectEvent((event: PointerEvent): void => {
    const now = robotUnder(event) ?? standsIn(event.target, (el) => el.closest('[data-stands]'));
    if (now !== pointed && !(focused && now === null)) set({ pointed: now, focused: false });
  });
  useEffect(() => {
    const el = layer.current?.parentElement;
    if (el == null) return;
    const away = (): void => set(NOTHING);
    const reached = (event: FocusEvent): void => {
      const on = standsIn(event.target, (el) =>
        el.matches(':focus-visible') ? el.querySelector('[data-stands]') : null,
      );
      if (on !== null && event.target instanceof SVGElement) set({ pointed: on, focused: true });
    };
    const [pressed, moved] = [(event: MouseEvent) => press(event), (event: PointerEvent) => over(event)];
    el.addEventListener('click', pressed, { capture: true });
    el.addEventListener('pointermove', moved);
    el.addEventListener('pointerleave', away);
    el.addEventListener('focusin', reached);
    el.addEventListener('focusout', away);
    return () => {
      el.removeEventListener('click', pressed, { capture: true });
      el.removeEventListener('pointermove', moved);
      el.removeEventListener('pointerleave', away);
      el.removeEventListener('focusin', reached);
      el.removeEventListener('focusout', away);
    };
  }, [layer]);
  return { pointed, focused };
}
