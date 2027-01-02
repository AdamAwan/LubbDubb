import type {
  OutfitId,
  RoofId,
  SentCard,
  ThemeId,
  ThingKind,
  TownBuy,
  TownBuyKind,
  TownFacts,
  TownGoal,
  TownJob,
  TownRobot,
  TownThing,
} from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/robot-town.md#what-is-stored

/** A finished goal as the store holds it: the contract's row, when it was recorded, and its postcard as sent. */
export interface StoredTownGoal extends TownGoal {
  recordedAt: string;
  card: SentCard | null;
}

export class TownStore {
  constructor(private readonly ctx: StoreContext) {}

  /** Every write of `work` lands, or none does. */
  together<T>(work: () => T): T {
    return this.ctx.db.transaction(work)();
  }

  foundedAt(): string | null {
    const row = this.ctx.prep(`SELECT founded_at FROM town WHERE id = 1`).get() as { founded_at: string } | undefined;
    return row?.founded_at ?? null;
  }

  found(): string {
    this.ctx.prep(`INSERT OR IGNORE INTO town (id, founded_at) VALUES (1, ?)`).run(this.ctx.now());
    return this.foundedAt() as string;
  }

  /** False where the goal was already recorded, and then nothing is changed. */
  recordGoal(goal: Omit<StoredTownGoal, 'recordedAt'>): boolean {
    return (
      this.ctx
        .prep(
          `INSERT OR IGNORE INTO town_goals (ref, number, title, finished_at, recorded_at, cogs, free_go, facts, card)
           VALUES (@ref, @number, @title, @finishedAt, @recordedAt, @cogs, @freeGo, @facts, @card)`,
        )
        .run({
          ...goal,
          recordedAt: this.ctx.now(),
          freeGo: goal.freeGo ? 1 : 0,
          facts: JSON.stringify(goal.facts),
          card: goal.card === null ? null : JSON.stringify(goal.card),
        }).changes > 0
    );
  }

  /** Oldest finished first. */
  goals(): StoredTownGoal[] {
    const rows = this.ctx.prep(`SELECT * FROM town_goals ORDER BY finished_at, number`).all() as GoalRow[];
    return rows.map((r) => ({
      ref: r.ref,
      number: r.number,
      title: r.title,
      finishedAt: r.finished_at,
      recordedAt: r.recorded_at,
      cogs: r.cogs,
      freeGo: r.free_go === 1,
      facts: JSON.parse(r.facts) as TownFacts,
      card: r.card === null ? null : (JSON.parse(r.card) as SentCard),
    }));
  }

  goalRefs(): Set<string> {
    const rows = this.ctx.prep(`SELECT ref FROM town_goals`).all() as { ref: string }[];
    return new Set(rows.map((r) => r.ref));
  }

  things(): TownThing[] {
    return this.ctx.prep(`SELECT ref, thing, by, at FROM town_things ORDER BY at, rowid`).all() as TownThing[];
  }

  /** False where the goal's thing was already picked. */
  pick(ref: string, thing: ThingKind, by: TownThing['by']): boolean {
    return (
      this.ctx
        .prep(`INSERT OR IGNORE INTO town_things (ref, thing, by, at) VALUES (?, ?, ?, ?)`)
        .run(ref, thing, by, this.ctx.now()).changes > 0
    );
  }

  robots(): TownRobot[] {
    return this.ctx
      .prep(`SELECT id, name, trade, outfit, joined_at AS joinedAt FROM town_robots ORDER BY id`)
      .all() as TownRobot[];
  }

  addRobot(robot: Omit<TownRobot, 'id'>): void {
    this.ctx
      .prep(`INSERT INTO town_robots (name, trade, outfit, joined_at) VALUES (@name, @trade, @outfit, @joinedAt)`)
      .run(robot);
  }

  renameRobot(id: number, name: string): void {
    this.ctx.prep(`UPDATE town_robots SET name = ? WHERE id = ?`).run(name, id);
  }

  dressRobot(id: number, outfit: OutfitId): void {
    this.ctx.prep(`UPDATE town_robots SET outfit = ? WHERE id = ?`).run(outfit, id);
  }

  job(taskId: string): TownJob | null {
    return (this.ctx.prep(`${SELECT_JOBS} WHERE task_id = ?`).get(taskId) as TownJob | undefined) ?? null;
  }

  /** The jobs a robot is still out on. */
  outJobs(): TownJob[] {
    return this.ctx.prep(`${SELECT_JOBS} WHERE ended_at IS NULL ORDER BY started_at, rowid`).all() as TownJob[];
  }

  jobsOn(goal: string): TownJob[] {
    return this.ctx.prep(`${SELECT_JOBS} WHERE goal = ? ORDER BY started_at, rowid`).all(goal) as TownJob[];
  }

  /** When each robot last came back; one that never went out is absent. */
  lastBack(): Map<number, string> {
    const rows = this.ctx
      .prep(`SELECT robot, MAX(ended_at) AS at FROM town_jobs WHERE ended_at IS NOT NULL GROUP BY robot`)
      .all() as { robot: number; at: string }[];
    return new Map(rows.map((r) => [r.robot, r.at]));
  }

  /** Oldest first. */
  jobs(): TownJob[] {
    const rows = this.ctx.prep(`${SELECT_JOBS} ORDER BY started_at, rowid`).all();
    return rows as TownJob[];
  }

  startJob(job: TownJob): void {
    this.ctx
      .prep(
        `INSERT OR IGNORE INTO town_jobs (task_id, robot, goal, trade, started_at, ended_at)
         VALUES (@taskId, @robot, @goal, @trade, @startedAt, @endedAt)`,
      )
      .run(job);
  }

  endJob(taskId: string, endedAt: string): void {
    this.ctx.prep(`UPDATE town_jobs SET ended_at = ? WHERE task_id = ? AND ended_at IS NULL`).run(endedAt, taskId);
  }

  /** An interrupted task that runs again: the same robot is out on it. */
  resumeJob(taskId: string): void {
    this.ctx.prep(`UPDATE town_jobs SET ended_at = NULL WHERE task_id = ?`).run(taskId);
  }

  /** What was earned and spent, added up. Nothing stores the balance. */
  sums(): { goals: number; earned: number; spent: number; freeGoes: number } {
    return this.ctx
      .prep(
        `SELECT (SELECT COUNT(*) FROM town_goals) AS goals,
                (SELECT COALESCE(SUM(cogs), 0) FROM town_goals) + (SELECT COALESCE(SUM(cogs), 0) FROM town_swaps) AS earned,
                (SELECT COALESCE(SUM(cogs), 0) FROM town_buys) AS spent,
                (SELECT COUNT(*) FROM town_goals WHERE free_go = 1)
                  - (SELECT COUNT(*) FROM town_buys WHERE free = 1)
                  - (SELECT COUNT(*) FROM town_swaps) AS freeGoes`,
      )
      .get() as { goals: number; earned: number; spent: number; freeGoes: number };
  }

  /** The newest goals that were paid, newest first. */
  paid(limit: number): { ref: string; cogs: number; freeGo: boolean }[] {
    const rows = this.ctx
      .prep(
        `SELECT ref, cogs, free_go FROM town_goals WHERE cogs > 0 ORDER BY recorded_at DESC, finished_at DESC, number DESC LIMIT ?`,
      )
      .all(limit) as { ref: string; cogs: number; free_go: number }[];
    return rows.map((r) => ({ ref: r.ref, cogs: r.cogs, freeGo: r.free_go === 1 }));
  }

  buys(): TownBuy[] {
    const rows = this.ctx.prep(`SELECT kind, item, cogs, free, at FROM town_buys ORDER BY at, rowid`).all() as BuyRow[];
    return rows.map((r) => ({ ...r, free: r.free === 1 }));
  }

  /** False where it is already owned. */
  buy(buy: Omit<TownBuy, 'at'>): boolean {
    return (
      this.ctx
        .prep(`INSERT OR IGNORE INTO town_buys (kind, item, cogs, free, at) VALUES (?, ?, ?, ?, ?)`)
        .run(buy.kind, buy.item, buy.cogs, buy.free ? 1 : 0, this.ctx.now()).changes > 0
    );
  }

  /** Turns every free go still unused into cogs, one row for each. */
  swapFreeGoes(cogs: number): void {
    const left = this.sums().freeGoes;
    if (left <= 0) return;
    this.ctx
      .prep(
        `INSERT INTO town_swaps (ref, cogs, at)
         SELECT ref, ?, ? FROM town_goals
          WHERE free_go = 1 AND ref NOT IN (SELECT ref FROM town_swaps)
          ORDER BY recorded_at DESC, number DESC LIMIT ?`,
      )
      .run(cogs, this.ctx.now(), left);
  }

  islandThemes(): Map<string, ThemeId> {
    const rows = this.ctx.prep(`SELECT island, theme FROM town_islands`).all() as { island: string; theme: ThemeId }[];
    return new Map(rows.map((r) => [r.island, r.theme]));
  }

  setIslandTheme(island: string, theme: ThemeId): void {
    this.ctx
      .prep(
        `INSERT INTO town_islands (island, theme) VALUES (?, ?)
         ON CONFLICT(island) DO UPDATE SET theme = excluded.theme`,
      )
      .run(island, theme);
  }

  roofs(): Map<number, RoofId> {
    const rows = this.ctx.prep(`SELECT feature, roof FROM town_roofs`).all() as { feature: number; roof: RoofId }[];
    return new Map(rows.map((r) => [r.feature, r.roof]));
  }

  setRoof(feature: number, roof: RoofId): void {
    this.ctx
      .prep(
        `INSERT INTO town_roofs (feature, roof) VALUES (?, ?)
         ON CONFLICT(feature) DO UPDATE SET roof = excluded.roof`,
      )
      .run(feature, roof);
  }
}

const SELECT_JOBS = `SELECT task_id AS taskId, robot, goal, trade, started_at AS startedAt, ended_at AS endedAt FROM town_jobs`;

interface GoalRow {
  ref: string;
  number: number;
  title: string;
  finished_at: string;
  recorded_at: string;
  cogs: number;
  free_go: number;
  facts: string;
  card: string | null;
}

interface BuyRow {
  kind: TownBuyKind;
  item: TownBuy['item'];
  cogs: number;
  free: number;
  at: string;
}
