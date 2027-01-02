import type { Store } from '../store/store.js';
import type { TaskSummary } from '../types.js';
import { issueOriginRef } from '../issueOrigins.js';
import { crewSize, nextRobot, replay, tradeOf, whoGoes } from './crew.js';
import type { TownRecords } from './records.js';
import { robotJob } from './robotJob.js';

// → docs/spec/robot-town.md#the-crew

const OUT: readonly TaskSummary['status'][] = ['running', 'waiting'];

/** Moves robots in until the crew is the size its goals give it. */
export function growCrew(store: Store, goals: number, joinedAt: (at: number) => string): void {
  for (let crew = store.town.robots(); crew.length < crewSize(goals); crew = store.town.robots())
    store.town.addRobot(nextRobot(crew, joinedAt(crew.length)));
}

/** Gives the crew the past it would have had, from the tasks still on record. */
export function replayPast(store: Store, records: TownRecords): void {
  const tasks = pastTasks(store).flatMap((task) => {
    const work = workOf(task, records);
    if (work === null) return [];
    const endedAt = OUT.includes(task.status) ? null : task.updatedAt;
    return [{ id: task.id, ...work, startedAt: task.createdAt, endedAt }];
  });
  for (const job of replay(store.town.robots(), tasks)) store.town.startJob(job);
}

export function firstTaskAt(store: Store): string | null {
  return pastTasks(store).reduce<string | null>(
    (first, task) => (first === null || task.createdAt < first ? task.createdAt : first),
    null,
  );
}

/** Brings home every robot whose task has ended, then sends one out on each task that has none. */
export function sendOut(store: Store, records: TownRecords, now: string): void {
  const running = store.tasks.listOutstandingTasks().filter((task) => OUT.includes(task.status));
  const ids = new Set(running.map((task) => task.id));
  for (const job of store.town.outJobs())
    if (!ids.has(job.taskId)) store.town.endJob(job.taskId, store.tasks.getTask(job.taskId)?.updatedAt ?? now);
  const busy = new Set(store.town.outJobs().map((job) => job.robot));
  const crew = store.town.robots();
  for (const task of running) {
    const held = store.town.job(task.id);
    if (held !== null) {
      if (held.endedAt === null || busy.has(held.robot)) continue;
      store.town.resumeJob(task.id);
      busy.add(held.robot);
      continue;
    }
    const work = workOf(task, records);
    const free = crew.filter((robot) => !busy.has(robot.id));
    const robot = work === null ? null : whoGoes(free, store.town.lastBack(), work.trade);
    if (work === null || robot === null) continue;
    busy.add(robot.id);
    store.town.startJob({
      taskId: task.id,
      robot: robot.id,
      goal: work.goal,
      trade: work.trade ?? robot.trade,
      startedAt: now,
      endedAt: null,
    });
  }
}

function pastTasks(store: Store): TaskSummary[] {
  return store.tasks.listTasks().filter((task) => task.agentId !== null && task.status !== 'queued');
}

function workOf(task: TaskSummary, records: TownRecords) {
  const origin = records.standsFor(task.originRef);
  const goal = records.goalOf(origin);
  return goal === null ? null : { goal: issueOriginRef('root', goal), trade: tradeOf(robotJob(origin)) };
}
