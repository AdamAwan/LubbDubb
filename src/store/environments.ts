import type {
  DeployedHead,
  EnvironmentDeploy,
  EnvironmentGateRelease,
  EnvironmentHealthReading,
  EnvironmentHealthState,
  EnvironmentHealthTier,
  EnvironmentReachStatus,
  EnvironmentReading,
  GoalArrival,
  GoalLanding,
} from '../types.js';
import type Database from 'better-sqlite3';
import type { StoreContext } from './context.js';
import type { ColumnMigrations } from './migrate.js';

// → docs/spec/store.md

export const ENVIRONMENT_COLUMNS: ColumnMigrations = {
  goal_arrivals: { watched_at: 'TEXT', sheeted_at: 'TEXT' },
  goal_landings: { on_integration: 'TEXT', merged_at: 'TEXT' },
  environment_reach: { status_since: 'TEXT' },
};

export function repairPartRefGoals(db: Database.Database): void {
  db.transaction(() => {
    db.prepare(
      `UPDATE goal_landings SET goal_ref = substr(goal_ref, 1, instr(goal_ref, ':part:') - 1)
       WHERE goal_ref LIKE 'issue:%:part:%'`,
    ).run();
    db.prepare(`DELETE FROM goal_arrivals WHERE goal_ref LIKE 'issue:%:part:%'`).run();
  })();
}

export class EnvironmentStore {
  constructor(private readonly ctx: StoreContext) {}

  recordGoalLanding(input: {
    prNumber: number;
    goalRef: string;
    sha: string;
    mergedAt: string | null;
    onIntegration?: boolean | null;
  }): void {
    this.ctx
      .prep(
        `INSERT OR IGNORE INTO goal_landings (pr_number, goal_ref, sha, recorded_at, merged_at, on_integration)
         VALUES (@prNumber, @goalRef, @sha, @recordedAt, @mergedAt, @onIntegration)`,
      )
      .run({ ...input, recordedAt: this.ctx.now(), onIntegration: yesNoOrNull(input.onIntegration ?? null) });
  }

  listGoalLandings(): GoalLanding[] {
    const rows = this.ctx
      .prep(`SELECT * FROM goal_landings ORDER BY recorded_at ASC, pr_number ASC`)
      .all() as LandingRow[];
    return rows.map((r) => ({
      prNumber: r.pr_number,
      goalRef: r.goal_ref,
      sha: r.sha,
      recordedAt: r.recorded_at,
      onIntegration: r.on_integration === null ? null : r.on_integration === 'yes',
      mergedAt: r.merged_at,
    }));
  }

  markLandingIntegration(prNumber: number, onIntegration: boolean): void {
    this.ctx.prep(`UPDATE goal_landings SET on_integration=? WHERE pr_number=?`).run(yesNo(onIntegration), prNumber);
  }

  carryLanding(input: {
    prNumber: number;
    goalRef: string;
    sha: string;
    onIntegration: boolean | null;
    mergedAt: string | null;
  }): void {
    this.ctx
      .prep(
        `INSERT INTO goal_landings (pr_number, goal_ref, sha, recorded_at, on_integration, merged_at)
         VALUES (@prNumber, @goalRef, @sha, @recordedAt, @onIntegration, @mergedAt)
         ON CONFLICT(pr_number) DO UPDATE SET sha = excluded.sha, on_integration = excluded.on_integration,
           merged_at = COALESCE(excluded.merged_at, merged_at)`,
      )
      .run({
        prNumber: input.prNumber,
        goalRef: input.goalRef,
        sha: input.sha,
        recordedAt: this.ctx.now(),
        onIntegration: yesNoOrNull(input.onIntegration),
        mergedAt: input.mergedAt,
      });
  }

  landedPrs(): ReadonlySet<number> {
    const rows = this.ctx.prep(`SELECT pr_number FROM goal_landings`).all() as { pr_number: number }[];
    return new Set(rows.map((r) => r.pr_number));
  }

  recordEnvironmentReach(input: {
    sha: string;
    environment: string;
    status: EnvironmentReachStatus;
    detail: string | null;
  }): void {
    this.ctx
      .prep(
        `INSERT INTO environment_reach (sha, environment, status, detail, observed_at, status_since)
         VALUES (@sha, @environment, @status, @detail, @observedAt, @observedAt)
         ON CONFLICT(sha, environment) DO UPDATE SET
           status_since = CASE WHEN environment_reach.status = excluded.status
                            THEN COALESCE(environment_reach.status_since, environment_reach.observed_at)
                            ELSE excluded.observed_at END,
           status = excluded.status, detail = excluded.detail, observed_at = excluded.observed_at`,
      )
      .run({ ...input, observedAt: this.ctx.now() });
  }

  recordGoalArrival(input: { goalRef: string; environment: string; arrivedAt: string }): void {
    this.ctx
      .prep(
        `INSERT OR IGNORE INTO goal_arrivals (goal_ref, environment, arrived_at, recorded_at, announced_at)
         VALUES (@goalRef, @environment, @arrivedAt, @recordedAt, NULL)`,
      )
      .run({ ...input, recordedAt: this.ctx.now() });
  }

  listGoalArrivals(): GoalArrival[] {
    const rows = this.ctx
      .prep(`SELECT * FROM goal_arrivals ORDER BY arrived_at DESC, environment ASC`)
      .all() as ArrivalRow[];
    return rows.map((r) => ({
      goalRef: r.goal_ref,
      environment: r.environment,
      arrivedAt: r.arrived_at,
      announcedAt: r.announced_at,
      watchedAt: r.watched_at,
      sheetedAt: r.sheeted_at,
    }));
  }

  markArrivalWatched(goalRef: string, environment: string): void {
    this.ctx
      .prep(`UPDATE goal_arrivals SET watched_at=? WHERE goal_ref=? AND environment=?`)
      .run(this.ctx.now(), goalRef, environment);
  }

  /**
   * Considered by `RemoteValidationDesk` — assembled, or found too old to assemble. Null means *not
   * considered yet*, which is what makes turning the feature on next month walk the history once
   * rather than sheeting every goal that ever arrived. → docs/spec/remote-validation.md
   */
  markArrivalSheeted(goalRef: string, environment: string): void {
    this.ctx
      .prep(`UPDATE goal_arrivals SET sheeted_at=? WHERE goal_ref=? AND environment=?`)
      .run(this.ctx.now(), goalRef, environment);
  }

  markArrivalAnnounced(goalRef: string, environment: string): void {
    this.ctx
      .prep(`UPDATE goal_arrivals SET announced_at=? WHERE goal_ref=? AND environment=?`)
      .run(this.ctx.now(), goalRef, environment);
  }

  releaseEnvironmentGate(goalRef: string, note: string): EnvironmentGateRelease {
    const release: EnvironmentGateRelease = { goalRef, note, releasedAt: this.ctx.now() };
    this.ctx
      .prep(
        `INSERT OR REPLACE INTO environment_gate_releases (goal_ref, note, released_at)
         VALUES (@goalRef, @note, @releasedAt)`,
      )
      .run(release);
    return release;
  }

  clearEnvironmentGateRelease(goalRef: string): void {
    this.ctx.prep(`DELETE FROM environment_gate_releases WHERE goal_ref=?`).run(goalRef);
  }

  listEnvironmentGateReleases(): EnvironmentGateRelease[] {
    const rows = this.ctx
      .prep(`SELECT * FROM environment_gate_releases ORDER BY released_at DESC`)
      .all() as ReleaseRow[];
    return rows.map((r) => ({ goalRef: r.goal_ref, note: r.note, releasedAt: r.released_at }));
  }

  recordEnvironmentHealth(input: {
    environment: string;
    state: EnvironmentHealthState;
    tier: EnvironmentHealthTier | null;
    reasons: string[];
    detail: string | null;
  }): void {
    this.ctx
      .prep(
        `INSERT INTO environment_health (environment, state, tier, reasons, detail, observed_at, changed_at)
         VALUES (@environment, @state, @tier, @reasons, @detail, @at, @at)
         ON CONFLICT(environment) DO UPDATE SET
           state=excluded.state, tier=excluded.tier, reasons=excluded.reasons,
           detail=excluded.detail, observed_at=excluded.observed_at,
           changed_at = CASE
             WHEN environment_health.state = excluded.state
              AND ifnull(environment_health.tier, '') = ifnull(excluded.tier, '')
             THEN environment_health.changed_at ELSE excluded.changed_at END`,
      )
      .run({
        environment: input.environment,
        state: input.state,
        tier: input.tier,
        reasons: JSON.stringify(input.reasons),
        detail: input.detail,
        at: this.ctx.now(),
      });
  }

  listEnvironmentHealth(): EnvironmentHealthReading[] {
    const rows = this.ctx.prep(`SELECT * FROM environment_health`).all() as HealthRow[];
    return rows.map((r) => ({
      environment: r.environment,
      state: r.state as EnvironmentHealthState,
      tier: r.tier as EnvironmentHealthTier | null,
      reasons: readReasons(r.reasons),
      detail: r.detail,
      observedAt: r.observed_at,
      changedAt: r.changed_at,
    }));
  }

  /**
   * A head that differs from the one held is a deploy, noticed now; the first head ever held is not.
   * Each head is also a row of the deploy history, carrying the release name where one was read.
   */
  recordEnvironmentHead(environment: string, sha: string, release: string | null = null): void {
    this.ctx.db.transaction(() => {
      this.recordDeploy(environment, sha, release);
      this.writeHead(environment, sha);
    })();
  }

  /** A head unlike the latest row's is a new row; the same head again only fills in a missing name. */
  private recordDeploy(environment: string, sha: string, release: string | null): void {
    const latest = this.latestDeployRow(environment);
    if (latest !== undefined && latest.sha === sha) {
      if (release !== null && latest.release === null)
        this.ctx.prep(`UPDATE environment_deploys SET release = ? WHERE id = ?`).run(release, latest.id);
      return;
    }
    const at = this.ctx.now();
    const held = this.getEnvironmentHead(environment);
    const moved = held !== null && held.sha !== sha;
    this.ctx
      .prep(
        `INSERT INTO environment_deploys (environment, sha, release, observed_at, deployed_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(environment, sha, release, at, moved ? at : null);
  }

  private writeHead(environment: string, sha: string): void {
    this.ctx
      .prep(
        `INSERT INTO environment_heads (environment, sha, previous_sha, observed_at, changed_at)
         VALUES (@environment, @sha, NULL, @at, NULL)
         ON CONFLICT(environment) DO UPDATE SET
           observed_at = excluded.observed_at,
           previous_sha = CASE WHEN environment_heads.sha = excluded.sha
             THEN environment_heads.previous_sha ELSE environment_heads.sha END,
           changed_at = CASE WHEN environment_heads.sha = excluded.sha
             THEN environment_heads.changed_at ELSE excluded.observed_at END,
           sha = excluded.sha`,
      )
      .run({ environment, sha, at: this.ctx.now() });
  }

  listEnvironmentDeploys(environment: string): EnvironmentDeploy[] {
    const rows = this.ctx
      .prep(`SELECT * FROM environment_deploys WHERE environment = ? ORDER BY id DESC`)
      .all(environment) as DeployRow[];
    return rows.map(deployOf);
  }

  /** The deploy an environment was on at `at`: the latest one read no later than it. */
  deployAt(environment: string, at: string): EnvironmentDeploy | null {
    const row = this.ctx
      .prep(`SELECT * FROM environment_deploys WHERE environment = ? AND observed_at <= ? ORDER BY id DESC LIMIT 1`)
      .get(environment, at) as DeployRow | undefined;
    return row === undefined ? null : deployOf(row);
  }

  latestDeploy(environment: string): EnvironmentDeploy | null {
    const row = this.latestDeployRow(environment);
    return row === undefined ? null : deployOf(row);
  }

  private latestDeployRow(environment: string): DeployRow | undefined {
    return this.ctx
      .prep(`SELECT * FROM environment_deploys WHERE environment = ? ORDER BY id DESC LIMIT 1`)
      .get(environment) as DeployRow | undefined;
  }

  getEnvironmentHead(environment: string): DeployedHead | null {
    const row = this.ctx.prep(`SELECT * FROM environment_heads WHERE environment = ?`).get(environment) as
      HeadRow | undefined;
    return row === undefined ? null : headOf(row);
  }

  listEnvironmentHeads(): DeployedHead[] {
    return (this.ctx.prep(`SELECT * FROM environment_heads`).all() as HeadRow[]).map(headOf);
  }

  listEnvironmentReach(): EnvironmentReading[] {
    const rows = this.ctx.prep(`SELECT * FROM environment_reach`).all() as ReachRow[];
    return rows.map((r) => ({
      sha: r.sha,
      environment: r.environment,
      status: r.status as EnvironmentReachStatus,
      detail: r.detail,
      observedAt: r.observed_at,
      statusSince: r.status_since ?? r.observed_at,
    }));
  }
}

interface LandingRow {
  pr_number: number;
  goal_ref: string;
  sha: string;
  recorded_at: string;
  on_integration: string | null;
  merged_at: string | null;
}

interface ArrivalRow {
  goal_ref: string;
  environment: string;
  arrived_at: string;
  recorded_at: string;
  announced_at: string | null;
  watched_at: string | null;
  sheeted_at: string | null;
}

interface ReleaseRow {
  goal_ref: string;
  note: string;
  released_at: string;
}

interface HealthRow {
  environment: string;
  state: string;
  tier: string | null;
  reasons: string;
  detail: string | null;
  observed_at: string;
  changed_at: string;
}

function readReasons(text: string): string[] {
  try {
    const json: unknown = JSON.parse(text);
    return Array.isArray(json) ? json.filter((r): r is string => typeof r === 'string') : [];
  } catch {
    return [];
  }
}

interface ReachRow {
  sha: string;
  environment: string;
  status: string;
  detail: string | null;
  observed_at: string;
  status_since: string | null;
}

interface HeadRow {
  environment: string;
  sha: string;
  previous_sha: string | null;
  observed_at: string;
  changed_at: string | null;
}

function headOf(r: HeadRow): DeployedHead {
  return {
    environment: r.environment,
    sha: r.sha,
    previousSha: r.previous_sha,
    observedAt: r.observed_at,
    changedAt: r.changed_at,
  };
}

interface DeployRow {
  id: number;
  environment: string;
  sha: string;
  release: string | null;
  observed_at: string;
  deployed_at: string | null;
}

function deployOf(r: DeployRow): EnvironmentDeploy {
  return {
    environment: r.environment,
    sha: r.sha,
    release: r.release,
    observedAt: r.observed_at,
    deployedAt: r.deployed_at,
  };
}

function yesNo(value: boolean): 'yes' | 'no' {
  return value ? 'yes' : 'no';
}

function yesNoOrNull(value: boolean | null): 'yes' | 'no' | null {
  return value === null ? null : yesNo(value);
}
