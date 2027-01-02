import type { JSX } from 'react';
import type { TownGlance } from '../types.js';
import type { CockpitActions } from '../cockpit/actions.js';
import { tabUsage } from '../cockpit/usage.js';
import { BareButton } from '../components/button.js';
import { plural } from '../view/plural.js';
import { Drawn } from './Drawn.js';
import { cardFrontArt } from './art/card.js';

// → docs/spec/needs-you.md#the-trophy-shelf

const FRONT = cardFrontArt('greetings', { crew: [], score: null, seed: 1 });

/** What stands where the trophy shelf would, while there is a town to say the same thing better. */
export function TownPostcard({ town, actions }: { town: TownGlance; actions: CockpitActions }): JSX.Element | null {
  if (town.goals === 0) return null;
  return (
    <BareButton usage={tabUsage('town')} className="cn-card cn-postcard" onClick={() => actions.openTab('town')}>
      <svg viewBox="0 0 480 320" width="72" height="48" aria-hidden="true">
        <Drawn art={FRONT} />
      </svg>
      <span>
        <b>Postcards from Robot Town</b>
        <em>{plural(town.goals, 'goal')} finished, and a card from each new one</em>
      </span>
    </BareButton>
  );
}
