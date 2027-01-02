import type { JSX } from 'react';
import { Ref } from '../../components/refs.js';
import type { TownIsland, TownPlaceView } from '../../types.js';
import { plural } from '../../view/plural.js';
import { thingArt } from '../art/places.js';
import { nextLook } from './names.js';
import { Picture, Sheet, shortDay, type SheetProps } from './parts.js';

// → docs/spec/robot-town.md#the-sheets

export function PlaceSheet({
  place,
  island,
  onOpen,
}: Pick<SheetProps, 'onOpen'> & { place: TownPlaceView; island: TownIsland }): JSX.Element {
  const count = place.goals.length;
  return (
    <Sheet title={place.name} onClose={() => onOpen(null)}>
      <div className="ts-stage ts-grass ts-low">
        <Picture of={thingArt(place.thing, count, island.theme)} label={`${place.name}, on ${island.name}`} />
      </div>
      <p>
        On {island.name}, made by {plural(count, 'goal')}. {nextLook(place.thing, count)}
      </p>
      <h4>The goals that made it</h4>
      <ul className="ts-goals">
        {place.goals.map((goal) => (
          <li key={goal.goal}>
            <Ref to={`issue:${goal.goal}`} />
            <span>{goal.title}</span>
            <time dateTime={goal.at}>{shortDay(goal.at)}</time>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
