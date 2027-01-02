import type {
  CardFront,
  OutfitId,
  RoofId,
  ThemeId,
  ThingKind,
  TownBuilding,
  TownCard,
  TownFloor,
  TownIsland,
  TownPlaceView,
  TownRobotView,
  TownShop,
  TownView,
  ToyId,
  Trade,
} from '../../src/wire.js';
import { OUTFITS, THEMES, TOY_SETS, TOWN_RULES } from '../../src/town/catalogue.js';

const NOW = Date.parse('2026-06-01T09:00:00.000Z');
const daysAgo = (days: number): string => new Date(NOW - days * 86_400_000).toISOString();

const TRADES: readonly Trade[] = ['builder', 'planner', 'reviewer', 'tester', 'investigator', 'builder'];
const NAMES =
  'Bolt Sprocket Pixel Widget Gizmo Rivet Cog Dot Fuse Hex Jot Kip Lug Moss Nib Orb Pip Quill Rusty Skip Tock Umber Volt Wren'.split(
    ' ',
  );

const outfitOf = (trade: Trade, turn: number): OutfitId => {
  const wardrobe = (Object.keys(OUTFITS) as OutfitId[]).filter((id) => OUTFITS[id].trade === trade);
  return wardrobe[turn % wardrobe.length] ?? 'hard-hat';
};

const robot = (i: number, dressed: boolean): TownRobotView => {
  const trade = TRADES[i % TRADES.length] ?? 'builder';
  return {
    id: i + 1,
    name: NAMES[i] ?? `Robot ${String(i + 1)}`,
    trade,
    outfit: outfitOf(trade, dressed ? Math.floor(i / 5) : 0),
    joinedAt: daysAgo(360 - i * 12),
    out: null,
    goals: [],
  };
};

const shop = (owned: { outfits: number; themes: number; toys: number }): TownShop => {
  const seaside = Object.entries(TOY_SETS[0]?.toys ?? {}) as [ToyId, string][];
  return {
    outfits: (Object.keys(OUTFITS) as OutfitId[]).map((id, i) => ({
      id,
      ...OUTFITS[id],
      owned: OUTFITS[id].cogs === 0 || i < owned.outfits,
    })),
    themes: (Object.keys(THEMES) as ThemeId[]).map((id, i) => ({
      id,
      ...THEMES[id],
      owned: i < owned.themes,
    })),
    toys: {
      owned: seaside.slice(0, owned.toys).map(([id, name]) => ({ id, name })),
      set: { number: 1, name: 'Seaside', left: seaside.length - owned.toys, of: seaside.length },
      cogs: TOWN_RULES.toyCogs,
    },
  };
};

/** A town on its first day: six robots, a hut and nothing built. */
export function newTown(): TownView {
  return {
    foundedAt: daysAgo(0),
    cogs: TOWN_RULES.giftCogs,
    freeGoes: 0,
    goals: 0,
    nextRobotIn: TOWN_RULES.goalsPerRobot,
    islands: [
      { id: 'square', name: 'Town Square', keeper: null, theme: 'seaside', goals: 0, buildings: [], places: [] },
    ],
    crew: Array.from({ length: TOWN_RULES.startingCrew }, (_, i) => robot(i, false)),
    cards: [],
    picks: [],
    shop: shop({ outfits: 0, themes: 1, toys: 0 }),
  };
}

const MODULES: readonly {
  name: string;
  features: readonly [string, RoofId, number][];
  places: readonly ThingKind[];
}[] = [
  {
    name: 'Catalogue',
    features: [
      ['Search', 'telescope', 5],
      ['Reviews', 'lighthouse', 3],
      ['Author pages', 'book', 3],
      ['For you', 'crystal-ball', 4],
      ['Kids', 'rocket', 4],
      ['Audiobooks', 'headphones', 3],
    ],
    places: ['woods', 'orchard', 'postbox'],
  },
  {
    name: 'Readers',
    features: [
      ['Accounts', 'castle', 3],
      ['Wishlists', 'star', 3],
      ['Book clubs', 'teacup', 4],
      ['Events', 'tent', 2],
      ['Loyalty', 'crown', 3],
      ['Stock alerts', 'bell', 2],
    ],
    places: ['garden', 'bandstand', 'pond'],
  },
  {
    name: 'Checkout',
    features: [
      ['Checkout', 'awning', 4],
      ['Gift cards', 'bow', 3],
      ['Returns', 'arrows', 4],
      ['Invoices', 'coins', 2],
      ['Pre-orders', 'hourglass', 4],
    ],
    places: ['market', 'clock'],
  },
  {
    name: 'Warehouse',
    features: [
      ['Delivery', 'balloon', 3],
      ['Second-hand', 'windmill', 2],
      ['Signed copies', 'pen', 4],
    ],
    places: ['harbour', 'allotment', 'signpost'],
  },
];

const floor = (feature: number, i: number): TownFloor => {
  const goal = feature * 10 + i;
  const light = (feature * 3 + i) % 9 === 0 ? 'dark' : (feature + i * 5) % 11 === 0 ? 'curtains' : 'lit';
  const why = {
    lit: 'Released, and its watch came back clean.',
    dark: 'Released, and its watch has not come back clean yet.',
    curtains: 'Nothing is watching this one.',
  }[light];
  const title = `Goal ${String(goal)} of this feature`;
  return { goal, title, built: true, windows: 1 + ((feature + i * 2) % 4), light, why, reopened: false };
};

const building = (feature: number, [title, roof, goals]: readonly [string, RoofId, number]): TownBuilding => ({
  feature,
  title,
  finished: true,
  roof,
  roofChosen: false,
  suggested: roof,
  floors: Array.from({ length: goals }, (_, i) => floor(feature, i)),
});

const unfinished = (feature: number): TownBuilding => {
  const whole = building(feature, ['Stock counts', 'parcel', 4]);
  return {
    ...whole,
    finished: false,
    floors: whole.floors.map((each, i) =>
      i === 0
        ? { ...each, reopened: true }
        : i === 1
          ? each
          : { ...each, built: false, light: 'dark' as const, why: 'Still to come.' },
    ),
  };
};

const PLACE_NAMES: Readonly<Partial<Record<ThingKind, string>>> = {
  woods: 'Woods',
  orchard: 'Orchard',
  postbox: 'Postbox',
  garden: 'Flower garden',
  bandstand: 'Bandstand',
  pond: 'Pond',
  market: 'Market',
  clock: 'Clock',
  harbour: 'Harbour',
  allotment: 'Allotment',
  signpost: 'Signpost',
  fountain: 'Fountain',
  playground: 'Playground',
};

const place = (thing: ThingKind, from: number, count: number): TownPlaceView => ({
  thing,
  name: PLACE_NAMES[thing] ?? thing,
  goals: Array.from({ length: count }, (_, i) => ({
    goal: from + i,
    title: `Small goal ${String(from + i)}`,
    at: daysAgo(300 - ((from + i) % 290)),
  })),
});

const COUNTS = [12, 9, 1];

const moduleIsland = (spec: (typeof MODULES)[number], at: number): TownIsland => {
  const buildings = spec.features.map((feature, i) => building(100 + at * 10 + i, feature));
  if (spec.name === 'Warehouse') buildings.push(unfinished(139));
  const places = spec.places.map((thing, i) => place(thing, 2000 + at * 100 + i * 20, COUNTS[i] ?? 1));
  const floors = buildings.flatMap((each) => each.floors).filter((each) => each.built).length;
  return {
    id: `module:${spec.name.toLowerCase()}`,
    name: spec.name,
    keeper: (['awake', 'asleep', 'asking', 'awake'] as const)[at] ?? 'awake',
    theme: 'seaside',
    goals: floors + places.reduce((sum, each) => sum + each.goals.length, 0),
    buildings,
    places,
  };
};

const FRONTS: readonly CardFront[] = [
  'grand-opening',
  'found-bug',
  'match',
  'ghost',
  'wish-dry',
  'twenty-questions',
  'full-speed',
  'all-parts',
  'night-shift',
  'express',
  'long-haul',
  'hole-in-one',
  'no-questions',
  'small-mighty',
  'greetings',
];

const card = (i: number, crew: readonly TownRobotView[]): TownCard => ({
  goal: 2000 + i,
  title: `Small goal ${String(2000 + i)}`,
  at: daysAgo(i),
  front: FRONTS[i % FRONTS.length] ?? 'greetings',
  score: FRONTS[i % FRONTS.length] === 'match' ? '3 – 2' : null,
  crew: [0, 1, 2].flatMap((j) => {
    const who = crew[(i * 5 + j) % crew.length];
    return who ? [{ name: who.name, trade: who.trade, outfit: who.outfit }] : [];
  }),
  street: 'Catalogue',
  roof: i % 2 === 0 ? 'telescope' : null,
  lines: ['We finished it.', 'Nobody had to ask you anything.'],
});

/** A town a year old: four modules, 20 features and 100 other goals. */
export function yearTown(): TownView {
  const modules = MODULES.map(moduleIsland);
  const square: TownIsland = {
    id: 'square',
    name: 'Town Square',
    keeper: null,
    theme: 'seaside',
    goals: 17,
    buildings: [],
    places: [place('fountain', 2900, 5), place('playground', 2920, 12)],
  };
  const islands = [square, ...modules];
  const goals = islands.flatMap((island) => [
    ...island.buildings.flatMap((each) => each.floors.filter((one) => one.built)),
    ...island.places.flatMap((each) => each.goals),
  ]);
  const crew = Array.from({ length: TOWN_RULES.maxCrew }, (_, i): TownRobotView => {
    const worked = [0, 1, 2].flatMap((j) => goals[(i * 7 + j * 29) % goals.length] ?? []);
    return {
      ...robot(i, true),
      goals: worked.map((one, j) => ({ goal: one.goal, title: one.title, at: daysAgo(i + j * 20) })),
    };
  });
  for (const [i, goal] of [
    [2, 333],
    [7, 341],
    [11, 352],
  ] as const) {
    const who = crew[i];
    if (who) who.out = { taskId: `task_${String(goal)}`, goal, trade: who.trade };
  }
  return {
    foundedAt: daysAgo(365),
    cogs: 340,
    freeGoes: 2,
    goals: goals.length,
    nextRobotIn: null,
    islands,
    crew,
    cards: Array.from({ length: 40 }, (_, i) => card(i, crew)),
    picks: [0, 1, 2].map((i) => ({
      goal: 410 + i,
      title: `Small goal ${String(410 + i)}`,
      finishedAt: daysAgo(0.2),
      until: daysAgo(-0.8),
      offers: [
        { why: 'new', thing: 'campsite', name: 'Campsite', count: 1 },
        { why: 'grow', thing: 'garden', name: 'Flower garden', count: 13 },
        { why: 'mark', thing: 'postbox', name: 'Postbox', count: 2 },
      ],
    })),
    shop: shop({ outfits: 14, themes: 3, toys: 12 }),
  };
}
