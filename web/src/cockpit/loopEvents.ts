// → docs/spec/cockpit.md#motion

/** Keeps anything, React's root and its portals above all, from listening for an animation starting its next loop. */
export function ignoreLoopEvents(target: EventTarget): void {
  const listen = target.addEventListener;
  target.addEventListener = function (this: EventTarget, type: string, ...rest: [never, never?]): void {
    if (!/animationiteration$/i.test(type)) listen.call(this, type, ...rest);
  };
}
