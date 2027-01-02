import type { CSSProperties, JSX } from 'react';
import type { TownGlance } from '../types.js';
import type { CockpitActions } from '../cockpit/actions.js';
import { BareButton } from '../components/button.js';
import { plural } from '../view/plural.js';
import { Drawn } from './Drawn.js';
import { cloud } from './art/cardScenes.js';
import { robotArt } from './art/crew.js';
import { box, line, path, place } from './art/rig.js';
import type { Dressed } from './art/types.js';

// → docs/spec/needs-you.md#the-strip-of-town

const wave = (x: number, y: number): string => line(`M${String(x)} ${String(y)} q8 -7 16 0 t16 0`, '#8fd3de', 3);

const boat = (x: number, y: number): string =>
  place(
    x,
    y,
    1,
    path('M2 -30 V-4 H-16Z', '#ff6b6b') +
      path('M5 -34 V-4 H24Z', '#e9eaee') +
      path('M-20 0 H28 L20 11 H-12Z', '#ff6b6b', 'stroke="#16181d" stroke-width="2"'),
  );

/** A slice of coast: the crew stand on its grass. */
const COAST =
  box(0, 0, 1200, 120, '#3b88b4') +
  [90, 300, 455, 560, 735, 880, 1010, 1130].map((x, i) => wave(x, 18 + ((i * 17) % 34))).join('') +
  cloud(690, 42, 0.5, '#f4f7fb') +
  cloud(1080, 38, 0.4, '#f4f7fb') +
  boat(840, 52) +
  path('M0 70 Q150 54 320 66 T640 62 T940 66 T1200 58 V120 H0Z', '#8fd3de') +
  path('M0 78 Q150 62 320 74 T640 70 T940 74 T1200 66 V120 H0Z', '#f0dca6') +
  path('M0 88 Q150 72 320 84 T640 80 T940 84 T1200 76 V120 H0Z', '#8cc27a');

const GAP = 'M-40 -138 h80 q19 0 19 19 v24 q0 19 -19 19 h-18 v74 h-44 v-74 h-18 q-19 0 -19 -19 v-24 q0 -19 19 -19Z';

function Figure({ who, out }: { who: Dressed; out: boolean }): JSX.Element {
  const art = out
    ? path(
        GAP,
        '#ffffff',
        'fill-opacity=".14" stroke="#ffffff" stroke-width="6" stroke-dasharray="14 12" opacity=".85"',
      )
    : robotArt(who, 'stand').art;
  return (
    <svg viewBox="-86 -204 172 210" aria-hidden="true">
      <Drawn art={art} />
    </svg>
  );
}

/** The town on Home: who is in, who is out, and what has been finished. Pressing it opens the town. */
export function HomeTown({ town, actions }: { town: TownGlance; actions: CockpitActions }): JSX.Element {
  const out = town.crew.filter((member) => member.out).length;
  const facts = [
    `${plural(town.goals, 'goal')} finished`,
    plural(town.cogs, 'cog'),
    ...(town.freeGoes === 0 ? [] : [town.freeGoes === 1 ? '1 free go' : `${String(town.freeGoes)} free goes`]),
  ];
  const home = `${String(town.crew.length - out)} at home${out === 0 ? '' : `, ${String(out)} out`}`;
  return (
    <BareButton
      usage="home.open"
      className="home-town"
      aria-label={`Robot Town: ${[...facts, home].join(', ')} — open it`}
      onClick={() => actions.openTab('town')}
    >
      <svg className="home-town-coast" viewBox="0 0 1200 120" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <Drawn art={COAST} />
      </svg>
      <span className="home-town-said">
        <b>Robot Town</b>
        <span>{facts.join(' · ')}</span>
      </span>
      <span className="home-town-crew" style={{ '--home-town-crew': town.crew.length } as CSSProperties}>
        {town.crew.map((member) => (
          <span key={member.name} title={`${member.name}${member.out ? ' is out' : ''}`}>
            <Figure who={member} out={member.out} />
          </span>
        ))}
      </span>
    </BareButton>
  );
}
