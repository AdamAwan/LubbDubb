import type { JSX } from 'react';
import type { TownIsland } from '../types.js';
import { Button } from '../components/button.js';
import { plural } from '../view/plural.js';
import type { Camera } from './camera.js';
import type { Spot } from './layout.js';
import type { TownOpen } from './open.js';
import type { IslandPlan } from './plan.js';

// → docs/spec/robot-town.md#the-page

const KEEPER: Readonly<Record<NonNullable<TownIsland['keeper']>, string>> = {
  awake: 'supervisor awake',
  asleep: 'supervisor asleep',
  asking: 'supervisor has a question for you',
  away: 'supervisor away',
};

/** What is on an island, in a few words. */
export function saidOfIsland(island: TownIsland): string {
  const building = island.buildings.filter((each) => !each.finished).length;
  const parts = [
    island.buildings.length > 0 ? plural(island.buildings.length, 'feature') : null,
    building > 0 ? `${building} on the way` : null,
    island.buildings.length === 0 && island.goals > 0 ? plural(island.goals, 'goal') : null,
    island.keeper === null ? null : KEEPER[island.keeper],
  ].filter((part) => part !== null);
  return parts.length === 0 ? 'nothing built yet' : parts.join(' · ');
}

interface Name {
  key: string;
  words: string;
  /** Where the middle of its top goes, on the canvas. */
  x: number;
  y: number;
  width: number;
}

const LETTER = 6.8;
const PILL = { side: 16, height: 18, widest: 168 };

const clear = (one: Name, other: Name): boolean =>
  Math.abs(one.x - other.x) * 2 > one.width + other.width || Math.abs(one.y - other.y) > PILL.height;

const placed = ({ at }: IslandPlan, camera: Camera, spot: Spot): { left: number; top: number } => ({
  left: camera.x + (at.x + spot.x) * camera.scale,
  top: camera.y + (at.y + spot.y + 10 * spot.scale) * camera.scale,
});

/** More than this to name, and only the buildings are. */
const CROWDED = 16;

/** The names there is room for. One that would cover another is left to its tooltip, and so are small things on a full island. */
export function namesOn(plan: IslandPlan, camera: Camera): Name[] {
  const { island, layout } = plan;
  const nameAt = (key: string, words: string, spot: Spot | undefined): Name[] =>
    spot === undefined
      ? []
      : [
          {
            key,
            words,
            x: placed(plan, camera, spot).left,
            y: placed(plan, camera, spot).top,
            width: Math.min(PILL.widest, words.length * LETTER + PILL.side),
          },
        ];
  const crowded = island.buildings.length + island.places.length > CROWDED;
  const all = [
    ...island.buildings.flatMap((each, i) => nameAt(`b${each.feature}`, each.title, layout.buildings[i])),
    ...(crowded ? [] : island.places).flatMap((each, i) => {
      const count = each.goals.length;
      return nameAt(`p${each.thing}`, count > 1 ? `${each.name} · ${count}` : each.name, layout.things[i]);
    }),
  ];
  return all.reduce<Name[]>((kept, name) => (kept.every((other) => clear(name, other)) ? [...kept, name] : kept), []);
}

/** What is written over an island once you are on it. Everything here is also the name of something drawn. */
export function IslandNames({
  plan,
  camera,
  toy,
}: {
  plan: IslandPlan;
  camera: Camera;
  /** The toy being pointed at, which is only named then. */
  toy: string | null;
}): JSX.Element {
  const pointed = plan.toys.find((each) => each.toy.id === toy);
  return (
    <div className="town-names" aria-hidden="true">
      {namesOn(plan, camera).map(({ key, words, x, y }) => (
        <span key={key} className="town-name" style={{ left: x, top: y, maxWidth: PILL.widest }}>
          {words}
        </span>
      ))}
      {pointed !== undefined && (
        <span className="town-name town-name-toy" style={placed(plan, camera, pointed.spot)}>
          {pointed.toy.name}
        </span>
      )}
    </div>
  );
}

/** The island's own line, over the top of the stage. */
export function IslandHead({
  island,
  onBack,
  onOpen,
}: {
  island: TownIsland;
  /** Null where this is the only island, so there is no map to go back to. */
  onBack: (() => void) | null;
  onOpen: (open: TownOpen) => void;
}): JSX.Element {
  return (
    <div className="town-head">
      {onBack !== null && (
        <Button size="small" usage="town.filter" onClick={onBack}>
          Back to the map
        </Button>
      )}
      <p className="town-plate">
        <b>{island.name}</b>
        <span>{saidOfIsland(island)}</span>
      </p>
      <Button size="small" usage="town.expand" onClick={() => onOpen('themes')}>
        Change its look
      </Button>
    </div>
  );
}
