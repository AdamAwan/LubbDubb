import { TOWN_RULES } from '../../src/town/catalogue.js';
import { tradeOf } from '../../src/town/crew.js';
import { robotJob } from '../../src/town/robotJob.js';
import type { AppState, TownGlance, TownRobotView, TownView } from '../../web/src/types.js';

import { demoYear } from './demoYear.js';

// → docs/spec/development.md#the-hosted-demo

type World = Pick<AppState, 'agents' | 'tasks'>;

/** Who takes each job the demo's agents are out on: one of its own trade, or whoever is left. */
function sentOut(crew: readonly TownRobotView[], { agents, tasks }: World): TownRobotView[] {
  const home = crew.map((robot): TownRobotView => ({ ...robot, out: null }));
  const rested = [...home].sort((a, b) => ((a.id * 7) % 25) - ((b.id * 7) % 25));
  for (const agent of agents) {
    if (agent.endedAt !== null) continue;
    const origin = tasks.find((task) => task.id === agent.taskId)?.originRef ?? null;
    const trade = tradeOf(robotJob(origin));
    if (trade === null) continue;
    const robot = rested.find((r) => r.out === null && r.trade === trade) ?? rested.find((r) => r.out === null);
    const goal = Number(/^(?:issue|pr):(\d+)/.exec(origin ?? '')?.[1]);
    if (robot !== undefined) robot.out = { taskId: agent.taskId, goal, trade };
  }
  return home;
}

/** The year-old town, with its crew out on the demo's own tasks. */
export function demoTown(world: World, now: number): TownView {
  const town = demoYear(now);
  return { ...town, crew: sentOut(town.crew, world) };
}

const paidFor = (parts: number): number =>
  Math.min(TOWN_RULES.maxGoalCogs, TOWN_RULES.goalCogs + TOWN_RULES.partCogs * Math.max(1, parts));

/** What `/api/state` says of that same town. `closed` is the demo's closed goals and how many parts each had. */
export function demoGlance(town: TownView, closed: readonly { number: number; parts: number }[]): TownGlance {
  return {
    out: Object.fromEntries(
      town.crew.flatMap(({ name, outfit, out }) =>
        out === null ? [] : [[out.taskId, { name, trade: out.trade, outfit }]],
      ),
    ),
    crew: town.crew.map(({ name, trade, outfit, out }) => ({ name, trade, outfit, out: out !== null })),
    cogs: town.cogs,
    freeGoes: town.freeGoes,
    goals: town.goals,
    buildings: town.islands.reduce((sum, island) => sum + island.buildings.length, 0),
    picks: town.picks.length,
    paid: Object.fromEntries(
      closed.map(({ number, parts }) => [`issue:${String(number)}`, { cogs: paidFor(parts), freeGo: true }]),
    ),
  };
}
