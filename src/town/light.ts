import { openWatchAsks } from '../environments/watchAsks.js';
import { watchWindowReadings, type WatchWindowReading } from '../environments/watchFinding.js';
import { groupBy, shortDay } from '../primitives.js';
import type { Store } from '../store/store.js';
import { watchVerdict } from '../supervisor/watch.js';
import type { GoalEvidence, GoalWatch, HumanTask, ProofItem, Supervisor, WatchPlanRecord } from '../types.js';
import type { FloorLight } from '../wire.js';

// → docs/spec/robot-town.md#the-light-on-a-floor

export interface Light {
  light: FloorLight;
  why: string;
}

const dark = (why: string): Light => ({ light: 'dark', why });
const PROBLEM = dark('The watch came back with a problem.');
const UNREAD = dark('The watch ended, but it could not be read.');
const UNRELEASED = dark('It has not been released yet.');
const CLEAN: Light = { light: 'lit', why: 'It was watched after release and came back clean.' };
const CURTAINS: Light = { light: 'curtains', why: 'Nobody is watching this one.' };

/** One view's look at every watch there is. */
export class TownLights {
  private readonly windows: ReadonlyMap<string, WatchWindowReading[]>;
  private readonly checks: ReadonlyMap<string, GoalWatch[]>;
  private readonly records: ReadonlyMap<string, WatchPlanRecord>;
  private readonly supervisors: ReadonlyMap<number, Supervisor>;
  private readonly evidence: ReadonlyMap<number, GoalEvidence[]>;
  private readonly outcomes: readonly HumanTask[];

  constructor(
    private readonly store: Store,
    private readonly now: Date,
  ) {
    const checks = store.watches.listGoalWatches().filter((check) => check.live);
    const readings = watchWindowReadings({
      windows: store.watches.listWatchWindows(),
      checks,
      readings: store.watches.listLatestWatchReadings(),
      waiting: openWatchAsks(store),
    });
    this.checks = groupBy(checks, (check) => check.originRef);
    this.windows = groupBy(readings, (reading) => reading.window.goalRef);
    this.records = new Map(store.watches.listWatchPlanRecords().map((record) => [record.goalRef, record]));
    this.supervisors = new Map(store.supervisor.list().map((supervisor) => [supervisor.goal, supervisor]));
    this.evidence = groupBy(store.supervisor.listAllEvidence(), (row) => row.goal);
    this.outcomes = store.humanTasks.listHumanTasksOfKind('outcome');
  }

  /** Every watch the goal has must be clean for the light to be on; with none at all, its curtains are shut. */
  of(goal: { ref: string; number: number }): Light {
    const said = [this.declared(goal.ref), this.planned(goal), this.owed(goal.ref)].filter((light) => light !== null);
    return said.find((light) => light.light === 'dark') ?? said[0] ?? CURTAINS;
  }

  private declared(ref: string): Light | null {
    if (!this.checks.has(ref)) return null;
    const windows = this.windows.get(ref) ?? [];
    if (windows.length === 0) return UNRELEASED;
    if (windows.some((w) => w.verdict === 'regressed')) return PROBLEM;
    const open = windows.filter((w) => w.window.settledAt === null).map((w) => w.window.settlesAt);
    if (open.length > 0) return dark(`Still being watched until ${shortDay(latest(open))}.`);
    if (windows.some((w) => w.awaiting)) return dark('Its last reading is waiting for a person.');
    return windows.every((w) => w.verdict === 'clean') ? CLEAN : UNREAD;
  }

  private planned(goal: { ref: string; number: number }): Light | null {
    const plan = this.store.supervisor.newestProofPlan(goal.number);
    const items =
      plan === null || plan.status === 'sent_back' ? [] : plan.items.filter((item) => item.kind === 'watch');
    if (items.length === 0) return null;
    const judged = watchVerdict(this.outcomes, goal.ref);
    if (judged?.outcome === 'regressed') return PROBLEM;
    if (judged?.outcome === 'not_proven') return dark('The watch ended without proving it worked.');
    if (judged !== null && judged.task.status === 'done') return CLEAN;
    return this.measured(goal.number, items);
  }

  private measured(goal: number, items: readonly ProofItem[]): Light {
    const newest = new Map((this.evidence.get(goal) ?? []).sort((a, b) => a.id - b.id).map((row) => [row.item, row]));
    const read = items.map((item) => newest.get(item.id));
    if (items.some((item, i) => item.looksFor !== 'usage' && read[i]?.verdict === 'fail')) return PROBLEM;
    const { watchStartedAt = null, watchLimitAt = null } = this.supervisors.get(goal) ?? {};
    if (watchStartedAt === null) return UNRELEASED;
    if (watchLimitAt !== null && Date.parse(watchLimitAt) > this.now.getTime())
      return dark(`Still being watched until ${shortDay(watchLimitAt)}.`);
    if (items.some((item, i) => item.looksFor === 'usage' && read[i]?.verdict === 'fail'))
      return dark('It has not been used enough to tell.');
    return read.every((row) => row?.verdict === 'pass' && row.seen > 0) ? CLEAN : UNREAD;
  }

  private owed(ref: string): Light | null {
    const record = this.records.get(ref);
    if (record === undefined || record.acceptedAt !== null) return null;
    if (record.authoredAt === null) return dark('Its watch has not been written yet.');
    return record.emptyReason === null ? dark('Its watch has not been agreed yet.') : null;
  }
}

function latest(times: readonly string[]): string {
  return times.reduce((a, b) => (b > a ? b : a));
}
