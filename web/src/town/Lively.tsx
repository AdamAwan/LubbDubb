import { useEffect, useRef, type JSX, type RefObject } from 'react';
import type { TownView } from '../types.js';
import type { Camera } from './camera.js';
import { usePointed, useShow, useSight, type LiveState } from './live/useShow.js';
import type { TownOpen } from './open.js';
import type { TownPlan } from './plan.js';

// → docs/spec/robot-town.md#the-lively-town

const robotName = (town: TownView, name: string): string | null => {
  const id = Number(/\/r(\d+)$/.exec(name)?.[1]);
  return town.crew.find((robot) => robot.id === id)?.name ?? null;
};

/** The whole town moving, drawn by the graphics card over the still drawing, whose buttons stay where they are. */
export function Lively({
  plan,
  town,
  inside,
  camera,
  moves,
  stage,
  onState,
  onOpen,
}: {
  plan: TownPlan;
  town: TownView;
  /** The island's id, or null for the map, where the islands are the only things to press. */
  inside: string | null;
  camera: Camera;
  moves: boolean;
  stage: RefObject<HTMLElement | null>;
  onState: (state: LiveState) => void;
  onOpen: (open: TownOpen) => void;
}): JSX.Element {
  const layer = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const ring = useRef<HTMLSpanElement>(null);
  const was = useRef<string | null | undefined>(undefined);
  const { show, ready } = useShow(layer, onState);
  const { pointed, focused } = usePointed(inside !== null && ready ? show : null, layer, (id) => onOpen(`robot:${id}`));

  useEffect(() => show?.set(plan, town), [show, plan, town]);
  useEffect(() => {
    show?.aim(camera, inside === null, was.current !== undefined && was.current !== inside);
    was.current = inside;
  }, [show, camera, inside]);
  useSight(show, layer, stage, camera);
  useEffect(() => show?.play(moves), [show, moves]);
  useEffect(() => show?.point(pointed, { label: label.current, ring: ring.current }), [show, pointed]);

  const name = pointed === null || inside === null ? null : robotName(town, pointed);
  return (
    <>
      <div ref={layer} className={ready ? 'town-live town-live-ready' : 'town-live'} aria-hidden="true" />
      <span ref={label} className="town-name town-name-robot" hidden={name === null} aria-hidden="true">
        {name}
      </span>
      <span ref={ring} className="town-ring" hidden={!focused} aria-hidden="true" />
    </>
  );
}
