import { useLayoutEffect, useRef, useState, type JSX } from 'react';
import { readOpen, type OpenThing } from '../open.js';
import type { TownOpen } from '../open.js';
import type { TownView } from '../../types.js';
import type { TownActions } from '../useTown.js';
import { AlbumSheet, CardSheet } from './CardSheets.js';
import { FeatureSheet } from './FeatureSheet.js';
import { Sheet, type SheetProps } from './parts.js';
import { PickSheet } from './PickSheet.js';
import { PlaceSheet } from './PlaceSheet.js';
import { RobotSheet } from './RobotSheet.js';
import { TailorSheet } from './TailorSheet.js';
import { ThemesSheet } from './ThemesSheet.js';
import { ToysSheet } from './ToysSheet.js';

// → docs/spec/robot-town.md#the-sheets

function Missing({ said, onOpen }: { said: string } & Pick<SheetProps, 'onOpen'>): JSX.Element {
  return (
    <Sheet title="Not here" size="narrow" onClose={() => onOpen(null)}>
      <p>{said}</p>
    </Sheet>
  );
}

type Fitting = { dressing: number | null; onDressing: (robot: number | null) => void };

function OneOf({
  thing,
  onDressing,
  ...props
}: SheetProps & Pick<Fitting, 'onDressing'> & { thing: OpenThing }): JSX.Element | null {
  const { town, onOpen } = props;
  if (thing.kind === 'robot') {
    const robot = town.crew.find((each) => each.id === thing.robot);
    if (robot === undefined) return <Missing said="No such robot lives in this town." onOpen={onOpen} />;
    const toTailor = (): void => {
      onDressing(robot.id);
      onOpen('tailor');
    };
    return <RobotSheet {...props} robot={robot} onTailor={toTailor} />;
  }
  if (thing.kind === 'feature') {
    for (const island of town.islands) {
      const building = island.buildings.find((each) => each.feature === thing.feature);
      if (building !== undefined) return <FeatureSheet {...props} building={building} island={island} />;
    }
    return <Missing said="That feature has no building in town." onOpen={onOpen} />;
  }
  if (thing.kind === 'place') {
    const island = town.islands.find((each) => each.id === thing.island);
    const place = island?.places.find((each) => each.thing === thing.thing);
    if (island === undefined || place === undefined)
      return <Missing said="There is nothing like that on this island." onOpen={onOpen} />;
    return <PlaceSheet place={place} island={island} onOpen={onOpen} />;
  }
  return null;
}

function Shop({
  thing,
  dressing,
  onDressing,
  at,
  ...props
}: SheetProps & Fitting & { thing: OpenThing; at: string | null }): JSX.Element | null {
  const { town, onOpen } = props;
  if (thing.kind === 'tailor') return <TailorSheet {...props} dressing={dressing} onDressing={onDressing} />;
  if (thing.kind === 'toys') return <ToysSheet {...props} />;
  if (thing.kind === 'themes') return <ThemesSheet {...props} at={at} />;
  if (thing.kind === 'cards') return <AlbumSheet cards={town.cards} onOpen={onOpen} />;
  if (thing.kind === 'card') {
    const card = town.cards.find((each) => each.goal === thing.goal);
    if (card === undefined) return <Missing said="That goal sent no postcard." onOpen={onOpen} />;
    return <CardSheet card={card} cards={town.cards} onOpen={onOpen} />;
  }
  return null;
}

/** Keeps the goal it opened on, which leaves the town's list as soon as it is picked for. */
function Picking({ goal, ...props }: SheetProps & { goal: number }): JSX.Element {
  const found = props.town.picks.find((each) => each.goal === goal);
  const held = useRef(found);
  const pick = found ?? held.current;
  return pick === undefined ? (
    <Missing said="That goal already has its place in town." onOpen={props.onOpen} />
  ) : (
    <PickSheet {...props} pick={pick} />
  );
}

/** Whatever is open over the town. Closing it gives the focus back to what opened it. */
export function TownSheets({
  town,
  open,
  actions,
  onOpen,
  at = null,
}: {
  town: TownView;
  open: TownOpen | null;
  actions: TownActions;
  onOpen: (open: TownOpen | null) => void;
  /** The island being looked at, which the looks are shown on first. */
  at?: string | null;
}): JSX.Element | null {
  const [dressing, setDressing] = useState<number | null>(null);
  const shown = open !== null;
  useLayoutEffect(() => {
    if (!shown) return;
    const opener = document.activeElement;
    return () => {
      if (opener instanceof HTMLElement || opener instanceof SVGElement) opener.focus({ preventScroll: true });
    };
  }, [shown]);

  const thing = open === null ? null : readOpen(open);
  if (thing === null || open === null) return null;
  const props = { town, actions, onOpen };
  if (thing.kind === 'pick') return <Picking key={open} {...props} goal={thing.goal} />;
  return 'robot' in thing || 'feature' in thing || 'island' in thing ? (
    <OneOf key={open} {...props} thing={thing} onDressing={setDressing} />
  ) : (
    <Shop key={thing.kind} {...props} thing={thing} at={at} dressing={dressing} onDressing={setDressing} />
  );
}
