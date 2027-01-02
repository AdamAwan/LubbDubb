import { useState, type JSX } from 'react';
import { BareButton } from '../../components/button.js';
import { Ref } from '../../components/refs.js';
import type { TownPick } from '../../types.js';
import { plural } from '../../view/plural.js';
import { thingArt } from '../art/places.js';
import { once } from '../Drawn.js';
import { arrives } from './names.js';
import { Picture, Sheet, useAct, type SheetProps } from './parts.js';

// → docs/spec/robot-town.md#picking-one-of-three

type Offer = TownPick['offers'][number];

const WHYS: Readonly<Record<Offer['why'], string>> = {
  new: 'Start something new',
  grow: 'Grow what you have',
  mark: 'Mark what it was about',
};

const FRAME = { width: 232, height: 165 };

function becomes({ thing, count }: Offer): string {
  if (count === 1) return 'The first one here';
  const more = arrives(thing, count);
  return `${count - 1} → ${count}${more === null ? '' : `: ${more}`}`;
}

const dayOf = (iso: string): string => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long' });

export function PickSheet({ pick: asked, town, actions, onOpen }: SheetProps & { pick: TownPick }): JSX.Element {
  const [pick] = useState(asked);
  const { busy, refusal, run } = useAct();
  const rest = town.picks.filter((each) => each.goal !== pick.goal);
  const choose = async (offer: Offer): Promise<void> => {
    const done = await run(() => actions.pick(pick.goal, offer.thing));
    const next = rest[0];
    if (done !== null) onOpen(next === undefined ? null : `pick:${next.goal}`);
  };
  return (
    <Sheet title="What should it add to the town?" size="wide" refusal={refusal} onClose={() => onOpen(null)}>
      <p className="ts-asked">
        <Ref to={`issue:${pick.goal}`} /> <b>{pick.title}</b> is done.
      </p>
      <ul className="ts-picks">
        {pick.offers.map((offer) => (
          <li key={offer.why + offer.thing}>
            <BareButton
              usage="town.edit"
              className="ts-pick"
              disabled={busy}
              aria-label={`${WHYS[offer.why]}: ${offer.name}. ${becomes(offer)}`}
              onClick={() => void choose(offer)}
            >
              <em>{WHYS[offer.why]}</em>
              <Picture
                of={once(`sheet thing ${offer.thing} ${offer.count}`, () =>
                  thingArt(offer.thing, offer.count, 'seaside'),
                )}
                frame={FRAME}
              />
              <span>
                <b>{offer.name}</b>
                {becomes(offer)}
              </span>
            </BareButton>
          </li>
        ))}
      </ul>
      <p className="ts-dim">
        If you leave it, LubbDubb picks on {dayOf(pick.until)}.
        {rest.length > 0 && ` ${plural(rest.length, 'more goal')} can be picked for after this.`}
      </p>
    </Sheet>
  );
}
