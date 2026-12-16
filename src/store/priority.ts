import type { GoalPriority, PriorityOverride, PushedItem } from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/store.md

export class PriorityStore {
  constructor(private readonly ctx: StoreContext) {}

  setPriorityOverrides(origins: string[]): void {
    const ts = this.ctx.now();
    const tx = this.ctx.db.transaction((rows: string[]) => {
      this.ctx.prep(`DELETE FROM priority_overrides`).run();
      const insert = this.ctx.prep(
        `INSERT INTO priority_overrides (origin, rank, updated_at, last_seen_at) VALUES (?, ?, ?, ?)`,
      );
      rows.forEach((origin, rank) => insert.run(origin, rank, ts, ts));
    });
    tx(origins);
  }

  listPriorityOverrides(): PriorityOverride[] {
    const rows = this.ctx
      .prep(`SELECT origin, rank FROM priority_overrides ORDER BY rank ASC`)
      .all() as PriorityOverride[];
    return rows.map((r) => ({ origin: r.origin, rank: r.rank }));
  }

  reconcilePriorityOverrides(trackedOrigins: readonly string[], ttlMs: number): void {
    const now = this.ctx.now();
    const tx = this.ctx.db.transaction(() => {
      if (trackedOrigins.length > 0)
        this.ctx
          .prep(`UPDATE priority_overrides SET last_seen_at=? WHERE origin IN (SELECT value FROM json_each(?))`)
          .run(now, JSON.stringify(trackedOrigins));
      if (ttlMs > 0) {
        const cutoff = new Date(Date.parse(now) - ttlMs).toISOString();
        this.ctx.prep(`DELETE FROM priority_overrides WHERE last_seen_at < ?`).run(cutoff);
      }
    });
    tx();
  }

  setGoalPriority(originRef: string, priority: boolean): void {
    if (!priority) {
      this.ctx.prep(`DELETE FROM goal_priorities WHERE origin=?`).run(originRef);
      return;
    }
    this.ctx
      .prep(`INSERT INTO goal_priorities (origin, created_at) VALUES (?, ?) ON CONFLICT(origin) DO NOTHING`)
      .run(originRef, this.ctx.now());
  }

  listGoalPriorities(): GoalPriority[] {
    const rows = this.ctx.prep(`SELECT origin, created_at FROM goal_priorities ORDER BY created_at ASC`).all() as {
      origin: string;
      created_at: string;
    }[];
    return rows.map((r) => ({ originRef: r.origin, since: r.created_at }));
  }

  setPush(origin: string, pushed: boolean): void {
    if (!pushed) {
      this.ctx.prep(`DELETE FROM pushed_items WHERE origin=?`).run(origin);
      return;
    }
    const ts = this.ctx.now();
    this.ctx
      .prep(
        `INSERT INTO pushed_items (origin, created_at, last_seen_at) VALUES (?, ?, ?) ON CONFLICT(origin) DO UPDATE SET last_seen_at=excluded.last_seen_at`,
      )
      .run(origin, ts, ts);
  }

  listPushes(): PushedItem[] {
    const rows = this.ctx.prep(`SELECT origin, created_at FROM pushed_items ORDER BY created_at ASC`).all() as {
      origin: string;
      created_at: string;
    }[];
    return rows.map((r) => ({ origin: r.origin, since: r.created_at }));
  }

  /** Keeps each push that covers tracked work and drops one that covered nothing for `ttlMs`. */
  reconcilePushes(tracked: readonly string[], ttlMs: number): void {
    const now = this.ctx.now();
    const tx = this.ctx.db.transaction(() => {
      this.ctx
        .prep(`UPDATE pushed_items SET last_seen_at=? WHERE origin IN (SELECT value FROM json_each(?))`)
        .run(now, JSON.stringify(tracked));
      if (ttlMs > 0) {
        const cutoff = new Date(Date.parse(now) - ttlMs).toISOString();
        this.ctx.prep(`DELETE FROM pushed_items WHERE last_seen_at < ?`).run(cutoff);
      }
    });
    tx();
  }
}
