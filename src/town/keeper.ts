import { randomInt } from 'node:crypto';
import { issueOriginRef } from '../issueOrigins.js';
import type { Store } from '../store/store.js';
import type { StoredTownGoal } from '../store/town.js';
import type { ThingKind, ToyId, TownBuy } from '../types.js';
import type { TownGlance, TownView } from '../wire.js';
import { sendCard } from './cards.js';
import { OUTFITS, THEMES, TOWN_RULES } from './catalogue.js';
import { finishedGoals, type FinishedGoal, type FinishedPolicy } from './finished.js';
import { readLayout, standingOn, type TownLayout } from './layout.js';
import { isThing, offersFor, townPick } from './places.js';
import { TownRecords } from './records.js';
import { isRoof } from './roofs.js';
import { firstTaskAt, growCrew, replayPast, sendOut } from './roster.js';
import { isOutfit, isTheme, owned, purse, toySet } from './shop.js';
import { townGlance, townView } from './view.js';

// → docs/spec/robot-town.md

const MAX_NAME = 20;

interface TownOptions extends FinishedPolicy {
  enabled: boolean;
  /** Whether the project names modules and they have supervisors. */
  modules: boolean;
}

interface TownDeps {
  now?: () => Date;
  /** One of `count` things, from 0: what the toy machine turns on. */
  pick?: (count: number) => number;
}

export type TownRefusal = { ok: false; status: 400 | 404 | 409; error: string };
type Answer<T extends object = object> = ({ ok: true } & T) | TownRefusal;

const refuse = (status: TownRefusal['status'], error: string): TownRefusal => ({ ok: false, status, error });
const DONE: { ok: true } = { ok: true };

/** Everything the town does, all of it after the fact: it reads finished work and never changes what happens next. */
export class TownKeeper {
  private held: TownGlance | null = null;
  private readonly now: () => Date;
  private readonly pickOne: (count: number) => number;

  constructor(
    private readonly store: Store,
    private readonly options: TownOptions,
    deps: TownDeps = {},
  ) {
    this.now = deps.now ?? (() => new Date());
    this.pickOne = deps.pick ?? ((count) => randomInt(count));
  }

  /** One look at what has happened since the last one. All of it is written, or none of it. */
  scan(): void {
    if (!this.options.enabled) return;
    const { town } = this.store;
    town.together(() => {
      const records = new TownRecords(this.store);
      const fresh = finishedGoals(this.store, this.options, town.goalRefs());
      if (town.foundedAt() === null) this.found(fresh, records);
      else {
        sendOut(this.store, records, this.now().toISOString());
        const foundedAt = Date.parse(town.foundedAt() ?? '');
        this.record(fresh, records, (goal) => Date.parse(goal.finishedAt) < foundedAt);
        growCrew(this.store, town.sums().goals, () => this.now().toISOString());
      }
      this.pickForYou();
      this.swapLeftovers();
    });
    this.held = null;
  }

  /** What every snapshot carries. Worked out once after each change, and held. */
  glance(): TownGlance | null {
    if (!this.open()) return null;
    return (this.held ??= townGlance(this.store, this.layout(this.store.town.goals())));
  }

  view(): Answer<{ view: TownView }> {
    const foundedAt = this.options.enabled ? this.store.town.foundedAt() : null;
    if (foundedAt === null) return this.closed();
    const goals = this.store.town.goals();
    const layout = this.layout(goals);
    const look = { store: this.store, foundedAt, goals, layout, modules: this.options.modules, now: this.now() };
    return { ok: true, view: townView(look) };
  }

  pick(number: number, thing: string): Answer {
    return this.change(() => {
      const layout = this.layout(this.store.town.goals());
      const ref = issueOriginRef('root', number);
      const spot = layout.loose.find(({ goal }) => goal.ref === ref);
      if (spot === undefined) {
        if (layout.featureOf.has(number)) return refuse(409, 'That goal is a floor of its feature, so it has no pick.');
        return refuse(404, 'That goal is not in the town.');
      }
      if (spot.thing !== null) return refuse(409, 'That goal has already been picked for.');
      const standing = standingOn(layout, spot.island);
      const offered = offersFor(spot.goal, standing).some((offer) => offer.thing === thing);
      if (!isThing(thing) || (!offered && !standing.has(thing)))
        return refuse(400, 'That is not one of the things this goal can become.');
      this.store.town.pick(ref, thing, 'you');
      return DONE;
    });
  }

  editRobot(id: number, edit: { name?: string; outfit?: string }): Answer {
    return this.change(() => {
      const crew = this.store.town.robots();
      const robot = crew.find((r) => r.id === id);
      if (robot === undefined) return refuse(404, 'There is no robot like that in the town.');
      const name = edit.name?.trim();
      const { outfit } = edit;
      if (name === undefined && outfit === undefined) return refuse(400, 'Give the robot a name or an outfit.');
      if (name !== undefined) {
        if (name.length === 0 || name.length > MAX_NAME) return refuse(400, 'A name is 1 to 20 characters.');
        if (crew.some((r) => r.id !== id && r.name.toLowerCase() === name.toLowerCase()))
          return refuse(409, 'Another robot already has that name.');
      }
      if (outfit !== undefined) {
        if (!isOutfit(outfit)) return refuse(400, 'There is no outfit like that.');
        if (OUTFITS[outfit].trade !== robot.trade) return refuse(400, `That outfit is for a ${OUTFITS[outfit].trade}.`);
        if (!owned(this.store.town.buys()).outfit(outfit)) return refuse(409, 'You do not own that outfit yet.');
        this.store.town.dressRobot(id, outfit);
      }
      if (name !== undefined) this.store.town.renameRobot(id, name);
      return DONE;
    });
  }

  buy(kind: 'outfit' | 'theme', item: string): Answer {
    return this.change(() => {
      const mine = owned(this.store.town.buys());
      if (kind === 'outfit') {
        if (!isOutfit(item)) return refuse(400, 'There is no outfit like that.');
        return this.pay({ kind, item, cogs: OUTFITS[item].cogs }, mine.outfit(item));
      }
      if (!isTheme(item)) return refuse(400, 'There is no theme like that.');
      return this.pay({ kind, item, cogs: THEMES[item].cogs }, mine.theme(item));
    });
  }

  /** One go on the toy machine: a free go first, then cogs. */
  toy(): Answer<{ toy: ToyId; name: string }> {
    return this.change(() => {
      const { town } = this.store;
      const set = toySet(town.buys());
      if (set === null) return refuse(409, 'Every toy is out already.');
      const { cogs, freeGoes } = purse(this.store);
      const free = freeGoes > 0;
      if (!free && cogs < TOWN_RULES.toyCogs) return refuse(409, short(TOWN_RULES.toyCogs, cogs));
      const toy = set.left[this.pickOne(set.left.length)] ?? set.left[0]!;
      town.buy({ kind: 'toy', item: toy.id, cogs: free ? 0 : TOWN_RULES.toyCogs, free });
      this.swapLeftovers();
      return { ok: true, toy: toy.id, name: toy.name };
    });
  }

  setTheme(island: string, theme: string): Answer {
    return this.change(() => {
      if (!this.layout(this.store.town.goals()).islands.some((i) => i.id === island))
        return refuse(404, 'There is no island like that.');
      if (!isTheme(theme)) return refuse(400, 'There is no theme like that.');
      if (!owned(this.store.town.buys()).theme(theme)) return refuse(409, 'You do not own that theme yet.');
      this.store.town.setIslandTheme(island, theme);
      return DONE;
    });
  }

  setRoof(feature: number, roof: string): Answer {
    return this.change(() => {
      if (!this.layout(this.store.town.goals()).features.some((f) => f.number === feature))
        return refuse(404, 'That feature has no building in the town.');
      if (!isRoof(roof)) return refuse(400, 'There is no roof like that.');
      this.store.town.setRoof(feature, roof);
      return DONE;
    });
  }

  private open(): boolean {
    return this.options.enabled && this.store.town.foundedAt() !== null;
  }

  private closed(): TownRefusal {
    return refuse(404, this.options.enabled ? 'The town has not been founded yet.' : 'Robot Town is switched off.');
  }

  private change<T extends object>(work: () => Answer<T>): Answer<T> {
    if (!this.open()) return this.closed();
    const answer = this.store.town.together(work);
    this.held = null;
    return answer;
  }

  private layout(goals: Parameters<typeof readLayout>[2]): TownLayout {
    return readLayout(this.store, this.options, goals);
  }

  private pay(item: Pick<TownBuy, 'kind' | 'item' | 'cogs'>, has: boolean): Answer {
    if (has) return refuse(409, 'You already own that.');
    const { cogs } = purse(this.store);
    if (cogs < item.cogs) return refuse(409, short(item.cogs, cogs));
    this.store.town.buy({ ...item, free: false });
    return DONE;
  }

  private found(fresh: readonly FinishedGoal[], records: TownRecords): void {
    const { store } = this;
    const foundedAt = store.town.found();
    const began = [firstTaskAt(store), foundedAt].filter((at) => at !== null).sort()[0] ?? foundedAt;
    const { startingCrew, goalsPerRobot } = TOWN_RULES;
    growCrew(store, fresh.length, (at) =>
      at < startingCrew ? began : (fresh[(at - startingCrew + 1) * goalsPerRobot - 1]?.finishedAt ?? foundedAt),
    );
    replayPast(store, records);
    this.record(fresh, records, () => true);
  }

  /** Writes each finished goal once, with what it earned and the card it sent. One from before the town earns nothing. */
  private record(
    fresh: readonly FinishedGoal[],
    records: TownRecords,
    isBefore: (goal: FinishedGoal) => boolean,
  ): void {
    if (fresh.length === 0) return;
    const { town } = this.store;
    const layout = this.layout([...town.goals(), ...fresh]);
    const robots = new Map(town.robots().map((robot) => [robot.id, robot]));
    for (const goal of fresh) {
      const before = isBefore(goal);
      const read = records.factsOf(goal);
      const facts = before ? { ...read.facts, startedAt: null } : read.facts;
      const jobs = town.jobsOn(goal.ref);
      const crew = [...new Set(jobs.map((job) => job.robot))].flatMap((id) => {
        const robot = robots.get(id);
        return robot === undefined ? [] : [{ name: robot.name, trade: robot.trade, outfit: robot.outfit }];
      });
      const { goalCogs, partCogs, maxGoalCogs } = TOWN_RULES;
      town.recordGoal({
        ref: goal.ref,
        number: goal.number,
        title: goal.title,
        finishedAt: goal.finishedAt,
        cogs: before ? 0 : Math.min(maxGoalCogs, goalCogs + partCogs * facts.parts),
        freeGo: !before,
        facts,
        card: sendCard({
          number: goal.number,
          finishedAt: goal.finishedAt,
          facts,
          allMerged: read.allMerged,
          before,
          lastFloor: lastFloor(layout, goal.number),
          setOff: jobs.map((job) => job.startedAt),
          crew,
        }),
      });
    }
  }

  /** What nobody picked for in a day LubbDubb picks for, and every goal from before the town at once. */
  private pickForYou(): void {
    const { town } = this.store;
    const goals = town.goals();
    const layout = this.layout(goals);
    const byRef = new Map(goals.map((goal) => [goal.ref, goal]));
    const due = (goal: StoredTownGoal): boolean =>
      !goal.freeGo || this.now().getTime() >= Date.parse(goal.recordedAt) + TOWN_RULES.pickMs;
    const standing = new Map(layout.islands.map((island) => [island.id, standingOn(layout, island.id)]));
    for (const { goal, island, thing } of layout.loose) {
      const row = byRef.get(goal.ref);
      if (thing !== null || row === undefined || !due(row)) continue;
      const here = standing.get(island) ?? new Map<ThingKind, number>();
      const picked = townPick(offersFor(goal, here));
      town.pick(goal.ref, picked, 'town');
      here.set(picked, (here.get(picked) ?? 0) + 1);
      standing.set(island, here);
    }
  }

  private swapLeftovers(): void {
    if (toySet(this.store.town.buys()) === null) this.store.town.swapFreeGoes(TOWN_RULES.toyCogs);
  }
}

function short(cost: number, have: number): string {
  return `That costs ${String(cost)} cogs and you have ${String(have)}.`;
}

/** How tall the goal's building is, where the goal is its top floor and nothing under the feature is still open. */
function lastFloor(layout: TownLayout, goal: number): number | null {
  const plan = layout.features.find((feature) => feature.number === layout.featureOf.get(goal));
  if (plan === undefined || plan.built.length < 2 || plan.built.at(-1)?.number !== goal) return null;
  return plan.finished || plan.planned.length === 0 ? plan.built.length : null;
}
