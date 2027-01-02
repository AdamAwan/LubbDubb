import type { Store } from '../store/store.js';
import type { StoredTownGoal } from '../store/town.js';
import { issueSubtreeNumber } from '../issueOrigins.js';
import { moduleKey } from '../supervisor/module/moduleKey.js';
import type { ThemeId } from '../types.js';
import type {
  KeeperMood,
  TownBuilding,
  TownCard,
  TownGlance,
  TownIsland,
  TownPick,
  TownPlaceView,
  TownRobotView,
  TownView,
} from '../wire.js';
import { TOWN_RULES } from './catalogue.js';
import { SQUARE, standingOn, type FeaturePlan, type TownLayout } from './layout.js';
import { TownLights } from './light.js';
import { offersFor, thingName } from './places.js';
import { purse, shopView } from './shop.js';

// → docs/spec/robot-town.md#routes

const PAID_SHOWN = 20;

interface Look {
  store: Store;
  foundedAt: string;
  goals: readonly StoredTownGoal[];
  layout: TownLayout;
  modules: boolean;
  now: Date;
}

export function townView(look: Look): TownView {
  const { store, goals, layout } = look;
  const { cogs, freeGoes } = purse(store);
  const crew = crewView(store, goals);
  const { startingCrew, maxCrew, goalsPerRobot } = TOWN_RULES;
  const full = goals.length >= (maxCrew - startingCrew) * goalsPerRobot;
  return {
    foundedAt: look.foundedAt,
    cogs,
    freeGoes,
    goals: goals.length,
    nextRobotIn: full ? null : goalsPerRobot - (goals.length % goalsPerRobot),
    islands: islandViews(look),
    crew,
    cards: cardViews(look),
    picks: pickViews(goals, layout),
    shop: shopView(store.town.buys()),
  };
}

export function townGlance(store: Store, layout: TownLayout): TownGlance {
  const robots = new Map(store.town.robots().map((robot) => [robot.id, robot]));
  const out: TownGlance['out'] = {};
  const away = new Set<number>();
  for (const job of store.town.outJobs()) {
    const robot = robots.get(job.robot);
    if (robot === undefined) continue;
    away.add(robot.id);
    out[job.taskId] = { name: robot.name, trade: job.trade, outfit: robot.outfit };
  }
  return {
    out,
    crew: [...robots.values()].map(({ id, name, trade, outfit }) => ({ name, trade, outfit, out: away.has(id) })),
    ...purse(store),
    buildings: layout.features.filter((feature) => feature.built.length > 0).length,
    picks: layout.loose.filter(({ thing }) => thing === null).length,
    paid: Object.fromEntries(store.town.paid(PAID_SHOWN).map(({ ref, cogs, freeGo }) => [ref, { cogs, freeGo }])),
  };
}

function islandViews(look: Look): TownIsland[] {
  const { store, layout, goals } = look;
  const themes = store.town.islandThemes();
  const buildings = buildingViews(look);
  const titles = new Map(goals.map((goal) => [goal.ref, goal.title]));
  const mood = moods(store, look.modules);
  return layout.islands.map((island) => ({
    id: island.id,
    name: island.name,
    keeper: island.id === SQUARE ? null : mood(island.module),
    theme: themes.get(island.id) ?? ('seaside' satisfies ThemeId),
    goals: island.goals,
    buildings: buildings.filter((b) => b.island === island.id).map((b) => b.view),
    places: placeViews(layout, island.id, titles),
  }));
}

function buildingViews(look: Look): { island: string; view: TownBuilding }[] {
  const lights = new TownLights(look.store, look.now);
  const roofs = look.store.town.roofs();
  const facts = new Map(look.goals.map((goal) => [goal.number, goal.facts]));
  const view = (plan: FeaturePlan): TownBuilding => ({
    feature: plan.number,
    title: plan.title,
    finished: plan.finished,
    roof: roofs.get(plan.number) ?? plan.roof,
    roofChosen: roofs.has(plan.number),
    suggested: plan.roof,
    floors: [
      ...plan.built.map((goal) => ({
        goal: goal.number,
        title: goal.title,
        built: true,
        windows: facts.get(goal.number)?.parts ?? 1,
        ...lights.of(goal),
        reopened: look.layout.reopened.has(goal.number),
      })),
      ...plan.planned.map((goal) => ({
        goal: goal.number,
        title: goal.title,
        built: false,
        windows: 1,
        light: 'dark' as const,
        why: goal.started ? 'Work has started. It is not finished yet.' : 'Not started yet.',
        reopened: false,
      })),
    ],
  });
  return look.layout.features.map((plan) => ({ island: plan.island, view: view(plan) }));
}

function placeViews(layout: TownLayout, island: string, titles: ReadonlyMap<string, string>): TownPlaceView[] {
  const here = layout.loose.filter((l) => l.island === island);
  return [...standingOn(layout, island).keys()].map((thing) => ({
    thing,
    name: thingName(thing),
    goals: here
      .filter((l) => l.thing?.thing === thing)
      .map(({ goal }) => ({ goal: goal.number, title: titles.get(goal.ref) ?? goal.title, at: goal.finishedAt })),
  }));
}

function moods(store: Store, modules: boolean): (module: number | null) => KeeperMood {
  const asking = new Set<number>();
  for (const { context } of store.escalations.listOpenEscalations()) {
    const by = context.supervisor as { goal?: unknown } | undefined;
    for (const key of [context.module, by?.goal]) if (typeof key === 'number') asking.add(key);
  }
  return (module) => {
    const supervisor = module === null || !modules ? null : store.supervisor.get(moduleKey(module));
    if (module === null || supervisor === null || supervisor.status === 'retired') return 'away';
    if (asking.has(moduleKey(module))) return 'asking';
    return supervisor.status === 'waking' ? 'awake' : 'asleep';
  };
}

function crewView(store: Store, goals: readonly StoredTownGoal[]): TownRobotView[] {
  const titles = new Map(store.runs.listIssueRuns().map((run) => [run.issueNumber, run.title]));
  for (const goal of goals) titles.set(goal.number, goal.title);
  const jobs = store.town.jobs().reverse();
  return store.town.robots().map((robot) => {
    const mine = jobs.filter((job) => job.robot === robot.id);
    const out = mine.find((job) => job.endedAt === null);
    const worked = new Map<number, string>();
    for (const job of mine) {
      const goal = issueSubtreeNumber(job.goal);
      if (goal !== null && !worked.has(goal)) worked.set(goal, job.startedAt);
    }
    return {
      ...robot,
      out: out === undefined ? null : { taskId: out.taskId, goal: issueSubtreeNumber(out.goal) ?? 0, trade: out.trade },
      goals: [...worked].map(([goal, at]) => ({ goal, title: titles.get(goal) ?? `Goal #${String(goal)}`, at })),
    };
  });
}

function cardViews({ store, goals, layout }: Look): TownCard[] {
  const features = new Map(layout.features.map((feature) => [feature.number, feature]));
  const roofs = store.town.roofs();
  const islands = new Map(layout.islands.map((island) => [island.id, island.name]));
  const islandOf = new Map(layout.loose.map(({ goal, island }) => [goal.ref, island]));
  return [...goals].reverse().flatMap((goal): TownCard[] => {
    if (goal.card === null) return [];
    const feature = features.get(layout.featureOf.get(goal.number) ?? 0);
    return [
      {
        goal: goal.number,
        title: goal.title,
        at: goal.finishedAt,
        ...goal.card,
        street: feature?.title ?? islands.get(islandOf.get(goal.ref) ?? SQUARE) ?? 'Town Square',
        roof: feature === undefined ? null : (roofs.get(feature.number) ?? feature.roof),
      },
    ];
  });
}

function pickViews(goals: readonly StoredTownGoal[], layout: TownLayout): TownPick[] {
  const recorded = new Map(goals.map((goal) => [goal.ref, goal.recordedAt]));
  return layout.loose
    .filter(({ thing }) => thing === null)
    .map(({ goal, island }) => ({
      goal: goal.number,
      title: goal.title,
      finishedAt: goal.finishedAt,
      until: new Date(Date.parse(recorded.get(goal.ref) ?? goal.finishedAt) + TOWN_RULES.pickMs).toISOString(),
      offers: offersFor(goal, standingOn(layout, island)),
    }));
}
