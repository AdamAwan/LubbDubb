import { memo, type JSX, type ReactNode } from 'react';
import type { ThemeId, TownBuilding, TownCard, TownPlaceView } from '../types.js';
import { SvgButton } from '../components/button.js';
import { plural } from '../view/plural.js';
import { buildingArt } from './art/building.js';
import { cardFrontArt } from './art/card.js';
import { robotArt } from './art/crew.js';
import { thingArt } from './art/places.js';
import { DARK, PAPER, ellipse, path, place, plate } from './art/rig.js';
import { tailorArt, townHallArt, toyMachineArt } from './art/square.js';
import { toyArt } from './art/toys.js';
import type { Art, BuildingLook } from './art/types.js';
import { Drawn, once } from './Drawn.js';
import type { Spot } from './layout.js';
import type { Actor } from './Calm.js';
import { openPlace, type TownOpen } from './open.js';
import type { IslandPlan, Resident } from './plan.js';

// → docs/spec/robot-town.md#the-page

const BOARD = { cards: 14, across: 7 };

export const shade = (rx: number): Art => ellipse(0, 2, rx, rx * 0.2, DARK, 'opacity=".22"');

/** Where a robot would be standing, were it not out. */
const AWAY = path(
  'M-40 -138 h80 q19 0 19 19 v24 q0 19 -19 19 h-18 v46 h-44 v-46 h-18 q-19 0 -19 -19 v-24 q0 -19 19 -19Z',
  PAPER,
  `fill-opacity=".12" stroke="${PAPER}" stroke-width="5" stroke-dasharray="13 11" opacity=".75"`,
);

const ASKING = `<g class="tw-bob">${
  path(
    'M30 -262 h64 q16 0 16 16 v34 q0 16 -16 16 h-34 l-20 18 v-18 h-10 q-16 0 -16 -16 v-34 q0 -16 16 -16Z',
    PAPER,
    `stroke="${DARK}" stroke-width="4" stroke-linejoin="round"`,
  ) + plate(62, -229, '?', PAPER, DARK, 34)
}</g>`;

export const lookOf = (building: TownBuilding, robots: boolean): BuildingLook => ({
  seed: building.feature,
  floors: building.floors.map(({ built, windows, light, reopened }) => ({
    windows,
    light: built ? light : 'planned',
    scaffold: reopened,
  })),
  roof: building.finished ? building.roof : null,
  style: robots ? 'robots' : 'walls',
});

const saidOf = (building: TownBuilding): string => {
  const built = building.floors.filter((floor) => floor.built).length;
  const all = building.floors.length;
  const left = built === all ? '' : ` of ${all}`;
  return `${building.title}: ${built}${left} ${all === 1 ? 'goal' : 'goals'} built${building.finished ? ', finished' : ''}`;
};

export interface Standee {
  key: string;
  spot: Spot;
  art: Art;
  said: string;
  open: TownOpen | null;
  act?: Actor['act'];
  toy?: string;
  /** Where it has a crane, its parts. */
  crane?: ReturnType<typeof buildingArt>['crane'];
}

const ROBOTS: readonly ThemeId[] = ['circuit', 'giants', 'moon'];

const buildings = ({ island, layout }: IslandPlan): Standee[] =>
  island.buildings.flatMap((building, i) => {
    const spot = layout.buildings[i];
    if (spot === undefined) return [];
    const look = lookOf(building, ROBOTS.includes(island.theme));
    const { art, crane } = once(JSON.stringify(look), () => {
      const drawn = buildingArt(look);
      const under = shade(Math.min(92, drawn.width * 0.42));
      return { art: under + drawn.art, crane: drawn.crane && { ...drawn.crane, rest: under + drawn.crane.rest } };
    });
    const key = `b${building.feature}`;
    return [{ key, spot, art, crane, said: saidOf(building), open: `feature:${building.feature}` }];
  });

const saidOfPlace = (place: TownPlaceView): string => `${place.name}: ${plural(place.goals.length, 'goal')}`;

const places = ({ island, layout }: IslandPlan): Standee[] =>
  island.places.flatMap((each, i) => {
    const spot = layout.things[i];
    if (spot === undefined) return [];
    const count = each.goals.length;
    const art = once(`${each.thing} ${count} ${island.theme}`, () => thingArt(each.thing, count, island.theme).art);
    return [{ key: `p${each.thing}`, spot, art, said: saidOfPlace(each), open: openPlace(island.id, each.thing) }];
  });

const resident = ({ robot, spot, pose, strolls, flip }: Resident): Standee => {
  const said = `${robot.name}, ${robot.trade}${
    robot.out !== null ? `, out on #${robot.out.goal}` : pose === 'sleep' ? ', asleep' : ''
  }`;
  const art =
    pose === null
      ? AWAY
      : once(
          `robot ${robot.trade} ${robot.outfit} ${pose} ${String(flip)}`,
          () => shade(44) + robotArt(robot, pose, { flip }).art,
        );
  const acts: Pick<Standee, 'act'> = pose === null || pose === 'sleep' ? {} : { act: strolls ? 'stroll' : 'stand' };
  return { key: `r${robot.id}`, spot, art, said, open: `robot:${robot.id}`, ...acts };
};

const KEEPER = { trade: 'planner', outfit: 'artist' } as const;

const keeper = ({ island, layout }: IslandPlan): Standee[] => {
  const mood = island.keeper;
  if (mood === null || mood === 'away' || island.theme === 'giants') return [];
  const art = once(
    `keeper ${mood}`,
    () =>
      shade(46) +
      robotArt(KEEPER, mood === 'asleep' ? 'sleep' : 'stand', { captain: true }).art +
      (mood === 'asking' ? ASKING : ''),
  );
  const said = {
    asleep: `${island.name}’s supervisor is asleep`,
    awake: `${island.name}’s supervisor is awake`,
    asking: `${island.name}’s supervisor has a question for you`,
  }[mood];
  return [
    { key: 'keeper', spot: layout.keeper, art, said, open: null, ...(mood === 'asleep' ? {} : { act: 'stand' }) },
  ];
};

const board = (cards: readonly TownCard[], on: { x: number; y: number; width: number; height: number }): Art => {
  const [across, down] = [on.width / BOARD.across, on.height / 2];
  const scale = Math.min((across * 0.94) / 480, (down * 0.94) / 320);
  return cards
    .slice(0, BOARD.cards)
    .map((card, i) => {
      const x = on.x + (i % BOARD.across) * across + (across - 480 * scale) / 2;
      const y = on.y + Math.floor(i / BOARD.across) * down + (down - 320 * scale) / 2;
      return place(x, y, scale, cardFrontArt(card.front, { crew: card.crew, score: card.score, seed: card.goal }));
    })
    .join('');
};

const square = ({ layout }: IslandPlan, cards: readonly TownCard[], goals: number): Standee[] => {
  if (layout.fixed === undefined) return [];
  const { hall, tailor, machine } = layout.fixed;
  const pinned = cards.slice(0, BOARD.cards);
  const size = goals < 10 ? 'hut' : goals < 60 ? 'hall' : 'grand';
  const hallArt = once(`hall ${size} ${JSON.stringify(pinned)}`, () => {
    const drawn = townHallArt(goals);
    return shade(drawn.width * 0.44) + drawn.art + board(pinned, drawn.board);
  });
  return [
    { key: 'hall', spot: hall, art: hallArt, said: 'Town Hall: the postcards', open: 'cards' },
    {
      key: 'tailor',
      spot: tailor,
      art: once('tailor', () => shade(112) + tailorArt().art),
      said: 'Tailor',
      open: 'tailor',
    },
    {
      key: 'machine',
      spot: machine,
      art: once('machine', () => shade(62) + toyMachineArt().art),
      said: 'Toy machine',
      open: 'toys',
    },
  ];
};

const toys = ({ toys: owned }: IslandPlan): Standee[] =>
  owned.map(({ toy, spot }) => ({
    key: `t${toy.id}`,
    spot,
    art: once(`toy ${toy.id}`, () => {
      const drawn = toyArt(toy.id);
      return shade(drawn.width * 0.4) + drawn.art;
    }),
    said: toy.name,
    open: null,
    toy: toy.id,
  }));

/** Everything standing on one island, back to front. */
export const standing = (plan: IslandPlan, cards: readonly TownCard[], goals: number): Standee[] =>
  [
    ...buildings(plan),
    ...places(plan),
    ...plan.residents.map(resident),
    ...keeper(plan),
    ...square(plan, cards, goals),
    ...toys(plan),
  ].sort((a, b) => a.spot.y - b.spot.y);

/** How near something in front has to be to cover a robot. */
const REACH = { side: 58, up: 150 };

/** Those on an island with nothing standing in front of them, so that they can be drawn over the rest. */
export function actorsOn(plan: IslandPlan, cards: readonly TownCard[], goals: number): Actor[] {
  const all = standing(plan, cards, goals);
  return all.flatMap(({ key, spot, art, act }, i): Actor[] => {
    if (act === undefined) return [];
    const hidden = all.slice(i + 1).some((other) => {
      const beside = Math.abs(other.spot.x - spot.x) < REACH.side * (spot.scale + other.spot.scale);
      return beside && other.spot.y - spot.y < REACH.up * other.spot.scale;
    });
    const at = { ...spot, x: plan.at.x + spot.x, y: plan.at.y + spot.y };
    return hidden ? [] : [{ key: `${plan.island.id}/${key}`, spot: at, art, act }];
  });
}

function Stood({
  of,
  island,
  onOpen,
}: {
  of: Standee;
  island: string;
  onOpen: ((open: TownOpen) => void) | null;
}): JSX.Element {
  const { key, spot, art, said, open, act, toy } = of;
  const drawn = <Drawn art={art} x={spot.x} y={spot.y} scale={spot.scale} />;
  const body: ReactNode = (
    <g data-stands={`${island}/${key}`} data-walks={key.startsWith('r') && act !== undefined ? '' : undefined}>
      {drawn}
    </g>
  );
  if (onOpen === null) return <g>{body}</g>;
  return open === null ? (
    <g data-toy={toy}>
      <title>{said}</title>
      {body}
    </g>
  ) : (
    <SvgButton usage="town.expand" className="town-thing" onPress={() => onOpen(open)}>
      <title>{said}</title>
      {body}
    </SvgButton>
  );
}

/** Everything standing on one island. With no `onOpen` it is a picture: on the map, the island is the button. */
export const IslandScene = memo(function IslandScene({
  plan,
  cards,
  goals,
  onOpen,
}: {
  plan: IslandPlan;
  cards: readonly TownCard[];
  goals: number;
  onOpen: ((open: TownOpen) => void) | null;
}): JSX.Element {
  return (
    <g transform={`translate(${plan.at.x} ${plan.at.y})`}>
      {standing(plan, cards, goals).map((each) => (
        <Stood key={each.key} of={each} island={plan.island.id} onOpen={onOpen} />
      ))}
    </g>
  );
});
