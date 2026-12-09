import type { GoalPause, GoalPauseSpan } from '../types.js';
import type { ColumnMigrations } from './migrate.js';
import type { StoreContext } from './context.js';

// → docs/spec/44-snooze.md

export const PAUSE_COLUMNS: ColumnMigrations = { goal_pauses: { until: `TEXT` } };

export class PauseStore {
  constructor(private readonly ctx: StoreContext) {}

  setGoalPause(originRef: string, paused: boolean, until: string | null = null): void {
    const now = this.ctx.now();
    const tx = this.ctx.db.transaction(() => {
      this.ctx
        .prep(`UPDATE goal_pause_spans SET ended_at=? WHERE origin=? AND (ended_at IS NULL OR ended_at > ?)`)
        .run(now, originRef, now);
      if (!paused) {
        this.ctx.prep(`DELETE FROM goal_pauses WHERE origin=?`).run(originRef);
        return;
      }
      this.ctx
        .prep(
          `INSERT INTO goal_pauses (origin, created_at, until) VALUES (?, ?, ?)
             ON CONFLICT(origin) DO UPDATE SET until=excluded.until,
               created_at=CASE WHEN goal_pauses.until IS NOT NULL AND goal_pauses.until <= ? THEN excluded.created_at ELSE goal_pauses.created_at END`,
        )
        .run(originRef, now, until, now);
      this.ctx
        .prep(`INSERT INTO goal_pause_spans (origin, started_at, ended_at) VALUES (?, ?, ?)`)
        .run(originRef, now, until);
    });
    tx();
  }

  /** The pauses standing now: a dated one whose time has passed is over. */
  listGoalPauses(): GoalPause[] {
    const rows = this.ctx
      .prep(
        `SELECT origin, created_at, until FROM goal_pauses WHERE until IS NULL OR until > ? ORDER BY created_at ASC`,
      )
      .all(this.ctx.now()) as { origin: string; created_at: string; until: string | null }[];
    return rows.map((r) => ({ originRef: r.origin, since: r.created_at, until: r.until }));
  }

  listGoalPauseSpans(): GoalPauseSpan[] {
    const rows = this.ctx
      .prep(`SELECT origin, started_at, ended_at FROM goal_pause_spans ORDER BY started_at ASC`)
      .all() as { origin: string; started_at: string; ended_at: string | null }[];
    return rows.map((r) => ({ originRef: r.origin, from: r.started_at, to: r.ended_at }));
  }
}
