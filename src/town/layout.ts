import { issueOriginRef } from '../issueOrigins.js';
import type { Store } from '../store/store.js';
import type { StoredTownGoal } from '../store/town.js';
import { parentFeature } from '../supervisor/feature/featureOf.js';
import type { Issue, RoofId, ThingKind, TownThing } from '../types.js';
import { suggestRoofs } from './roofs.js';

// → docs/spec/robot-town.md#islands

export const SQUARE = 'square';

type Goal = Pick<StoredTownGoal, 'ref' | 'number' | 'title' | 'finishedAt'>;

interface PlannedGoal {
  number: number;
  title: string;
  started: boolean;
}

export interface FeaturePlan {
  number: number;
  title: string;
  finished: boolean;
  island: string;
  roof: RoofId;
  /** Oldest finished first. */
  built: Goal[];
  planned: PlannedGoal[];
}

interface IslandPlan {
  id: string;
  name: string;
  /** The module's row, where one was ever made for it: null on the Town Square, and for a module no feature was placed in. */
  module: number | null;
  goals: number;
}

export interface TownLayout {
  islands: IslandPlan[];
  features: FeaturePlan[];
  /** Finished goals with no feature, oldest first, and the island each is on. */
  loose: { goal: Goal; island: string; thing: TownThing | null }[];
  /** Goals finished here once and open in the tracker again. */
  reopened: ReadonlySet<number>;
  featureOf: ReadonlyMap<number, number>;
}

interface LayoutPolicy {
  /** Whether the project names modules at all. */
  modules: boolean;
  containerTypes: readonly string[];
}

function islandOfModule(name: string): string {
  return `module:${name}`;
}

/** Where everything stands now, worked out from what the store says now: a goal that moves takes its floor with it. */
export function readLayout(store: Store, policy: LayoutPolicy, goals: readonly Goal[]): TownLayout {
  const atlas = readAtlas(store, goals);
  const features = new Map<number, FeaturePlan>();
  const featureOf = new Map<number, number>();
  const islandOf = placer(store, policy);
  const featurePlan = (number: number, named: string | null): FeaturePlan => {
    const held = features.get(number);
    if (held !== undefined) return held;
    const ticket = atlas.ticket(number);
    const plan: FeaturePlan = {
      number,
      title: ticket?.title ?? named ?? `Feature #${String(number)}`,
      finished: ticket?.state === 'closed',
      island: islandOf.feature(number),
      roof: 'star',
      built: [],
      planned: [],
    };
    features.set(number, plan);
    return plan;
  };
  const things = new Map(store.town.things().map((thing) => [thing.ref, thing]));
  const loose: TownLayout['loose'] = [];
  for (const goal of goals) {
    const { feature, title } = atlas.featureOf(goal.number);
    if (feature === null) loose.push({ goal, island: islandOf.goal(goal.number), thing: things.get(goal.ref) ?? null });
    else {
      featureOf.set(goal.number, feature);
      featurePlan(feature, title).built.push(goal);
    }
  }
  const finished = new Set(goals.map((goal) => goal.number));
  const started = new Set(store.runs.listIssueRuns().map((run) => run.issueNumber));
  for (const issue of atlas.open) {
    if (finished.has(issue.number) || isContainer(store, policy, issue)) continue;
    const { feature, title } = atlas.featureOf(issue.number);
    if (feature === null) continue;
    featurePlan(feature, title).planned.push({
      number: issue.number,
      title: issue.title,
      started: started.has(issue.number),
    });
  }
  const plans = [...features.values()].sort((a, b) => a.number - b.number);
  return {
    islands: islandsOf(store, policy, plans, loose),
    features: withRoofs(plans),
    loose,
    reopened: new Set(atlas.open.map((issue) => issue.number).filter((number) => finished.has(number))),
    featureOf,
  };
}

/** The goals standing in each thing of an island. */
export function standingOn(layout: TownLayout, island: string): Map<ThingKind, number> {
  const count = new Map<ThingKind, number>();
  for (const { island: on, thing } of layout.loose)
    if (on === island && thing !== null) count.set(thing.thing, (count.get(thing.thing) ?? 0) + 1);
  return count;
}

function isContainer(store: Store, policy: LayoutPolicy, issue: Issue): boolean {
  if (issue.issueType !== undefined && policy.containerTypes.includes(issue.issueType)) return true;
  return store.features.isFeature(issue.number);
}

function withRoofs(plans: FeaturePlan[]): FeaturePlan[] {
  for (const island of new Set(plans.map((plan) => plan.island))) {
    const here = plans.filter((plan) => plan.island === island);
    const roofs = suggestRoofs(here);
    for (const plan of here) plan.roof = roofs.get(plan.number) as RoofId;
  }
  return plans;
}

function islandsOf(
  store: Store,
  policy: LayoutPolicy,
  plans: readonly FeaturePlan[],
  loose: TownLayout['loose'],
): IslandPlan[] {
  const count = new Map<string, number>();
  const add = (island: string, by: number): void => void count.set(island, (count.get(island) ?? 0) + by);
  for (const plan of plans) add(plan.island, plan.built.length);
  for (const { island } of loose) add(island, 1);
  const square = { id: SQUARE, name: 'Town Square', module: null, goals: count.get(SQUARE) ?? 0 };
  if (!policy.modules) return [square];
  const ids = new Map(store.modules.list().map((module) => [module.name, module.id]));
  const names = new Set([...ids.keys(), ...store.modules.placedGoals().map((placed) => placed.module)]);
  const islands = [...names].map((name) => ({
    id: islandOfModule(name),
    name,
    module: ids.get(name) ?? null,
    goals: count.get(islandOfModule(name)) ?? 0,
  }));
  return [square, ...islands];
}

function placer(store: Store, policy: LayoutPolicy) {
  const names = new Map(store.modules.list().map((module) => [module.id, module.name]));
  const onModule = (name: string | null | undefined): string => (name == null ? SQUARE : islandOfModule(name));
  return {
    feature: (feature: number): string => {
      if (!policy.modules) return SQUARE;
      const module = store.modules.moduleOf(feature)?.module ?? null;
      return onModule(module === null ? null : names.get(module));
    },
    goal: (goal: number): string => (policy.modules ? onModule(store.modules.goalModuleOf(goal)?.module) : SQUARE),
  };
}

/** What the tracker last said of each goal and its parent: the live world first, then the mirror. */
function readAtlas(store: Store, goals: readonly Goal[]) {
  const issues = store.world.getWorldBaseline()?.issues ?? [];
  const live = new Map(issues.map((issue) => [issue.number, issue]));
  const mirror = new Map(
    store.tickets.readTrackerItems(goals.map((goal) => goal.number)).map((item) => [item.number, item]),
  );
  const typeSaid = new Map(
    issues.flatMap(({ parent }) => (parent ? [[parent.number, parent.issueType] as const] : [])),
  );
  const above = new Set(
    [...goals.map((g) => mirror.get(g.number)?.parent?.number), ...issues.map((i) => i.parent?.number)].filter(
      (n) => n !== undefined,
    ),
  );
  for (const { number } of goals) above.add(store.features.featureOf(number)?.feature ?? number);
  const unread = [...above].filter((number) => !mirror.has(number));
  for (const item of store.tickets.readTrackerItems(unread)) mirror.set(item.number, item);
  const ticket = (number: number): { title: string; state: string; issueType?: string | null } | undefined =>
    live.get(number) ?? mirror.get(number);
  return {
    open: issues.filter((issue) => issue.state === 'open'),
    ticket,
    featureOf: (goal: number): { feature: number | null; title: string | null } => {
      const issue = live.get(goal);
      const parent = issue?.parent ?? mirror.get(goal)?.parent ?? null;
      const answered = store.features.featureOf(goal);
      if (answered !== undefined)
        return { feature: answered.feature, title: answered.feature === parent?.number ? parent.title : null };
      if (parent === null) return { feature: null, title: null };
      const issueType = ticket(parent.number)?.issueType ?? typeSaid.get(parent.number) ?? '';
      if (store.features.isFeature(parent.number)) return { feature: parent.number, title: parent.title };
      return { feature: parentFeature(asChild(goal, { ...parent, issueType })), title: parent.title };
    },
  };
}

function asChild(number: number, parent: { number: number; title: string; issueType: string }): Issue {
  return {
    id: issueOriginRef('root', number),
    number,
    title: '',
    body: '',
    labels: [],
    state: 'closed',
    linkedPrNumber: null,
    parent: { ...parent, workItemState: '', state: 'open' },
  };
}
