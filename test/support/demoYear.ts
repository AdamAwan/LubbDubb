import type { TownBuilding, TownCard, TownIsland, TownPick, TownRobotView, TownView } from '../../web/src/types.js';
import { yearTown } from './townFixtures.js';

// → docs/spec/development.md#the-hosted-demo

const DAY = 86_400_000;

const STEPS = [
  'the first page',
  'let people change it',
  'say what went wrong',
  'make it work on a phone',
  'tidy the words',
];

const SMALL = [
  'The footer overlaps the last book',
  'Show prices with two decimals',
  'Sort the sale page by newest',
  'The menu closes too soon',
  'Say when the shop is shut',
  'A long title breaks the card',
  'Remember the chosen currency',
  'The map opens on the wrong shop',
  'Spell the author’s name right',
  'Add the new opening hours',
  'The back button loses the filter',
  'Make the cover pictures sharper',
  'Show how many copies are left',
  'The help page has an old number',
];

/** The demo's own closed goals, in place of the year's newest small ones. */
const REAL: Readonly<Record<number, { goal: number; title: string }>> = {
  2901: { goal: 357, title: 'The basket page 500s when it is empty' },
  2902: { goal: 348, title: 'Say which edition is in stock' },
  2903: { goal: 335, title: 'Print a packing slip with every order' },
  2904: { goal: 329, title: 'The search box loses its text on back' },
  2920: { goal: 324, title: 'Show the series a book belongs to' },
  2921: { goal: 321, title: 'Let customers follow an author' },
  2922: { goal: 318, title: 'Remember the last shelf a customer browsed' },
};

/** Features not finished yet, by how many of their goals are. */
const BUILT: Readonly<Record<string, number>> = { Audiobooks: 2, 'Stock alerts': 0, 'Signed copies': 3 };

const GIANT = 'module:checkout';

const small = (goal: number): { goal: number; title: string } =>
  REAL[goal] ?? { goal, title: SMALL[goal % SMALL.length]! };

function staged(building: TownBuilding): TownBuilding {
  const built = BUILT[building.title];
  const floors = building.floors.map((floor, i) => {
    const titled = { ...floor, title: `${building.title}: ${STEPS[i % STEPS.length]!}` };
    return built === undefined || i < built
      ? titled
      : { ...titled, built: false, light: 'dark' as const, why: 'Still to come.' };
  });
  return { ...building, finished: building.finished && built === undefined, floors };
}

function lived(island: TownIsland): TownIsland {
  const buildings = island.buildings.map(staged);
  const places = island.places.map((place) => ({
    ...place,
    goals: place.goals.map((one) => ({ ...one, ...small(one.goal) })),
  }));
  const goals =
    buildings.reduce((sum, { floors }) => sum + floors.filter((floor) => floor.built).length, 0) +
    places.reduce((sum, place) => sum + place.goals.length, 0);
  return { ...island, buildings, places, goals, theme: island.id === GIANT ? 'giants' : island.theme };
}

type Sent = Pick<TownCard, 'goal' | 'title' | 'front' | 'lines'> & { days: number; score?: string };

const SENT: readonly Sent[] = [
  {
    ...REAL[2901]!,
    days: 0.06,
    front: 'found-bug',
    lines: ['We found the cause.', 'The basket is fine when it is empty now.'],
  },
  { ...REAL[2902]!, days: 4, front: 'no-questions', lines: ['We finished it.', 'Nobody had to ask you anything.'] },
  { ...REAL[2903]!, days: 8, front: 'all-parts', lines: ['All three parts went in.'] },
  {
    ...REAL[2904]!,
    days: 12,
    front: 'match',
    score: '3 – 2',
    lines: ['Review sent it back twice.', 'We won in the end.'],
  },
  {
    ...REAL[2920]!,
    days: 17,
    front: 'wish-dry',
    score: '4',
    lines: ['Its tests failed four times.', 'Then they passed.'],
  },
  { ...REAL[2921]!, days: 21, front: 'full-speed', lines: ['You said this one came first.', 'So we went first.'] },
  { ...REAL[2922]!, days: 26, front: 'small-mighty', lines: ['One small change.', 'We finished it.'] },
];

/** The demo's goals first, then the year's own in the order they were sent. */
function cards(town: TownView, now: number): TownCard[] {
  const first = SENT.map(({ days, score = null, ...sent }, i): TownCard => {
    const { crew } = town.cards[i * 2]!;
    return { ...sent, score, crew, at: new Date(now - days * DAY).toISOString(), street: 'Town Square', roof: null };
  });
  const last = now - 26 * DAY;
  const rest = town.cards.map((card, i): TownCard => {
    const at = new Date(last - (i + 1) * 2 * DAY).toISOString();
    return { ...card, ...small(card.goal), at };
  });
  return [...first, ...rest];
}

const PICKED = [
  { goal: 357, title: REAL[2901]!.title },
  { goal: 355, title: 'Say when a parcel is late' },
];

/** The same town with every time moved on, so a year ago is a year before `now`. */
function movedTo<T>(value: T, by: number): T {
  if (typeof value === 'string')
    return (/^\d{4}-\d\d-\d\dT/.test(value) ? new Date(Date.parse(value) + by).toISOString() : value) as T;
  if (Array.isArray(value)) return value.map((each: unknown) => movedTo(each, by)) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, movedTo(each, by)])) as T;
}

/** A year of the demo's bookshop: features at every stage, every kind of light, and things left to choose. */
export function demoYear(now: number): TownView {
  const base = yearTown();
  const town = movedTo(base, now - 365 * DAY - Date.parse(base.foundedAt));
  const islands = town.islands.map(lived);
  const titles = new Map(
    islands.flatMap(({ buildings }) =>
      buildings.flatMap(({ floors }) => floors.map((f) => [f.goal, f.title] as const)),
    ),
  );
  const crew = town.crew.map((robot): TownRobotView => ({
    ...robot,
    out: null,
    goals: robot.goals.map((one) => {
      const title = titles.get(one.goal);
      return title === undefined ? { ...one, ...small(one.goal) } : { ...one, title };
    }),
  }));
  const picks = PICKED.map((goal, i): TownPick => ({ ...town.picks[i]!, ...goal }));
  const themes = town.shop.themes.map((theme) => ({
    ...theme,
    owned: theme.id === 'seaside' || theme.id === 'giants',
  }));
  return {
    ...town,
    cogs: 420,
    freeGoes: 1,
    goals: islands.reduce((sum, island) => sum + island.goals, 0),
    islands,
    crew,
    cards: cards(town, now),
    picks,
    shop: { ...town.shop, themes },
  };
}
