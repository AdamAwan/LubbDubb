import type { OutfitId, TownJob, TownRobot, Trade } from '../types.js';
import { OUTFITS, TOWN_RULES } from './catalogue.js';
import type { RobotJob } from './robotJob.js';

// → docs/spec/robot-town.md#the-crew

/** Who moves in, in this order; past the list's end a name is one nobody has taken. */
const NAMES =
  'Sprocket Pip Maud Doris Gizmo Frank Biscuit Clementine Tock Wilf Mabel Rusty Olive Bolt Ned Hattie Cog Pearl Otis Dot Ferris Peggy Widget Stan Ivy Nutmeg Percy Flo Radar Ethel Toggle Bert Pickle Enid Ratchet Alf Marge Domino Cyril Bean'.split(
    ' ',
  );

/** Every trade is covered by the first six, builders twice. */
const FIRST: readonly Trade[] = ['builder', 'planner', 'reviewer', 'tester', 'investigator', 'builder'];
const AFTER: readonly Trade[] = ['reviewer', 'planner', 'tester', 'builder', 'investigator'];

const JOB_TRADE: Readonly<Record<RobotJob, Trade>> = {
  plan: 'planner',
  build: 'builder',
  fix: 'builder',
  review: 'reviewer',
  test: 'tester',
  investigate: 'investigator',
};

export function tradeOf(job: RobotJob | null): Trade | null {
  return job === null ? null : JOB_TRADE[job];
}

export function crewSize(goals: number): number {
  const { startingCrew, goalsPerRobot, maxCrew } = TOWN_RULES;
  return Math.min(maxCrew, startingCrew + Math.floor(goals / goalsPerRobot));
}

function starterOutfit(trade: Trade): OutfitId {
  const ids = Object.keys(OUTFITS) as OutfitId[];
  return ids.find((id) => OUTFITS[id].trade === trade && OUTFITS[id].cogs === 0) as OutfitId;
}

/** The robot that moves in after `crew`. */
export function nextRobot(crew: readonly Pick<TownRobot, 'name'>[], joinedAt: string): Omit<TownRobot, 'id'> {
  const taken = new Set(crew.map((robot) => robot.name.toLowerCase()));
  const at = crew.length;
  const trade = FIRST[at] ?? (AFTER[(at - FIRST.length) % AFTER.length] as Trade);
  const name = NAMES.find((n) => !taken.has(n.toLowerCase())) ?? `Robot ${String(at + 1)}`;
  return { name, trade, outfit: starterOutfit(trade), joinedAt };
}

/** The longest rested of those free: of the trade where one is, else of any. One never out has rested longest. */
export function whoGoes(
  free: readonly TownRobot[],
  lastBack: ReadonlyMap<number, string>,
  trade: Trade | null,
): TownRobot | null {
  const rested = [...free].sort(
    (a, b) => (lastBack.get(a.id) ?? '').localeCompare(lastBack.get(b.id) ?? '') || a.id - b.id,
  );
  return rested.find((robot) => robot.trade === trade) ?? rested[0] ?? null;
}

interface PastTask {
  id: string;
  goal: string;
  trade: Trade | null;
  startedAt: string;
  endedAt: string | null;
}

/** Who would have gone on each past task, oldest first, so the crew starts with a history. */
export function replay(crew: readonly TownRobot[], tasks: readonly PastTask[]): TownJob[] {
  const back = new Map<number, string>();
  const out = new Map<number, string | null>();
  const jobs: TownJob[] = [];
  for (const task of [...tasks].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
    const free = crew.filter((robot) => {
      const until = out.get(robot.id);
      return robot.joinedAt <= task.startedAt && until !== null && (until === undefined || until <= task.startedAt);
    });
    const robot = whoGoes(free, back, task.trade);
    if (robot === null) continue;
    out.set(robot.id, task.endedAt);
    if (task.endedAt !== null) back.set(robot.id, task.endedAt);
    jobs.push({
      taskId: task.id,
      robot: robot.id,
      goal: task.goal,
      trade: task.trade ?? robot.trade,
      startedAt: task.startedAt,
      endedAt: task.endedAt,
    });
  }
  return jobs;
}
