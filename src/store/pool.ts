import { poolStaleBefore, readPoolWeek } from '../pool/document.js';
import { isFaultCode } from '../insights/faultCodes.js';
import type { ColumnMigrations } from './migrate.js';
import type {
  LessonFix,
  PoolDigestDocument,
  PoolDigestRow,
  PoolClockKind,
  PoolFleetReading,
  PoolLessonRow,
  PoolPublication,
  PoolWeek,
  RemedyCause,
  RemedyKind,
} from '../types.js';
import type { StoreContext } from './context.js';

// → docs/spec/store.md

export const POOL_RETIRED_TABLES: readonly string[] = ['pool_claims'];

export const POOL_COLUMNS: ColumnMigrations = {
  pool_fleets: { behind: 'INTEGER NOT NULL DEFAULT 0' },
};

export class PoolStore {
  constructor(private readonly ctx: StoreContext) {}

  replaceFleetDigest(fleetId: string, project: string, document: PoolDigestDocument): void {
    const write = this.ctx.db.transaction(() => {
      this.ctx.prep(`DELETE FROM pool_digest_rows WHERE fleet_id=?`).run(fleetId);
      const insert = this.ctx.prep(
        `INSERT INTO pool_digest_rows (fleet_id, project, day, section, key, count, cost_usd, partial)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const [section, rows] of digestSections(document)) {
        for (const row of rows) {
          insert.run(fleetId, project, row.day, section, row.key, row.count, row.costUsd, row.partial ? 1 : 0);
        }
      }
      this.ctx.prep(`DELETE FROM pool_lessons WHERE fleet_id=?`).run(fleetId);
      const lesson = this.ctx.prep(
        `INSERT OR REPLACE INTO pool_lessons (fleet_id, project, kind, cause, documented, undocumented, fix, pr_url,
           merged_at, before_misses, before_returns, after_misses, after_returns)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const row of document.lessons) {
        lesson.run(
          fleetId,
          project,
          row.kind,
          row.cause,
          row.guards.documented,
          row.guards.undocumented,
          row.fix,
          row.prUrl,
          row.mergedAt,
          row.before.misses,
          row.before.returns,
          row.after?.misses ?? null,
          row.after?.returns ?? null,
        );
      }
      this.ctx.prep(`DELETE FROM pool_weeks WHERE fleet_id=?`).run(fleetId);
      if (document.week !== null) {
        this.ctx
          .prep(`INSERT INTO pool_weeks (fleet_id, project, week_to, body) VALUES (?, ?, ?, ?)`)
          .run(fleetId, project, document.week.to, JSON.stringify(document.week));
      }
    });
    write();
  }

  /** Everything mirrored of one fleet, as for a fleet whose document this build does not count. */
  dropFleetDigest(fleetId: string): void {
    const write = this.ctx.db.transaction(() => {
      for (const table of ['pool_digest_rows', 'pool_lessons', 'pool_weeks']) {
        this.ctx.prep(`DELETE FROM ${table} WHERE fleet_id=?`).run(fleetId);
      }
    });
    write();
  }

  listPoolWeeks(): PoolWeekMirrorRow[] {
    const rows = this.ctx.prep(`SELECT * FROM pool_weeks ORDER BY fleet_id ASC`).all() as WeekRow[];
    return rows.flatMap((r) => {
      const week = readPoolWeek(JSON.parse(r.body) as unknown);
      return week === null ? [] : [{ fleetId: r.fleet_id, project: r.project, week }];
    });
  }

  recordFleetReading(reading: Omit<PoolFleetReading, 'seenAt' | 'stale'>): void {
    this.ctx
      .prep(
        `INSERT INTO pool_fleets (fleet_id, project, digest_at, ahead, behind, seen_at)
         VALUES (@fleetId, @project, @digestAt, @ahead, @behind, @seenAt)
         ON CONFLICT(fleet_id) DO UPDATE SET
           project = excluded.project,
           digest_at = COALESCE(excluded.digest_at, pool_fleets.digest_at),
           ahead = excluded.ahead,
           behind = excluded.behind,
           seen_at = excluded.seen_at`,
      )
      .run({ ...reading, ahead: reading.ahead ? 1 : 0, behind: reading.behind ? 1 : 0, seenAt: this.ctx.now() });
  }

  recordOwnFleetReading(fleetId: string, project: string | null): void {
    this.ctx
      .prep(
        `INSERT INTO pool_fleets (fleet_id, project, digest_at, ahead, behind, seen_at)
         VALUES (@fleetId, @project, NULL, 0, 0, @seenAt)
         ON CONFLICT(fleet_id) DO UPDATE SET
           project = excluded.project,
           digest_at = NULL,
           ahead = 0,
           behind = 0,
           seen_at = excluded.seen_at`,
      )
      .run({ fleetId, project, seenAt: this.ctx.now() });
  }

  listPoolFleets(): PoolFleetReading[] {
    const before = poolStaleBefore(this.ctx.now());
    const rows = this.ctx.prep(`SELECT * FROM pool_fleets ORDER BY fleet_id ASC`).all() as FleetRow[];
    return rows.map((r) => ({
      fleetId: r.fleet_id,
      project: r.project,
      digestAt: r.digest_at,
      ahead: r.ahead === 1,
      behind: r.behind === 1,
      seenAt: r.seen_at,
      stale: (r.digest_at ?? r.seen_at) < before,
    }));
  }

  expireStaleDigests(): string[] {
    const before = poolStaleBefore(this.ctx.now());
    const rows = this.ctx
      .prep(
        `SELECT f.fleet_id AS fleet_id FROM pool_fleets f
          WHERE f.digest_at IS NOT NULL AND f.digest_at < ?
            AND (EXISTS (SELECT 1 FROM pool_digest_rows r WHERE r.fleet_id = f.fleet_id)
              OR EXISTS (SELECT 1 FROM pool_lessons l WHERE l.fleet_id = f.fleet_id)
              OR EXISTS (SELECT 1 FROM pool_weeks w WHERE w.fleet_id = f.fleet_id))`,
      )
      .all(before) as { fleet_id: string }[];
    const write = this.ctx.db.transaction(() => {
      for (const row of rows) this.dropFleetDigest(row.fleet_id);
    });
    write();
    return rows.map((r) => r.fleet_id);
  }

  listDigestRows(project: string | null): PoolDigestMirrorRow[] {
    const rows = (
      project === null
        ? this.ctx.prep(`SELECT * FROM pool_digest_rows ORDER BY day ASC`).all()
        : this.ctx.prep(`SELECT * FROM pool_digest_rows WHERE project=? ORDER BY day ASC`).all(project)
    ) as DigestRow[];
    return rows.map((r) => ({
      fleetId: r.fleet_id,
      project: r.project,
      day: r.day,
      section: r.section as PoolDigestSection,
      key: r.key,
      count: r.count,
      costUsd: r.cost_usd,
      partial: r.partial === 1,
    }));
  }

  /** One row per pull request URL: where two fleets published one lesson, the newer digest's reading stands. */
  listPoolLessons(): PoolLessonMirrorRow[] {
    const rows = this.ctx
      .prep(
        `SELECT l.* FROM pool_lessons l LEFT JOIN pool_fleets f ON f.fleet_id = l.fleet_id
          ORDER BY l.pr_url ASC, f.digest_at DESC, l.fleet_id ASC`,
      )
      .all() as LessonRow[];
    const seen = new Set<string>();
    const out: PoolLessonMirrorRow[] = [];
    for (const r of rows) {
      if (seen.has(r.pr_url)) continue;
      seen.add(r.pr_url);
      out.push({
        fleetId: r.fleet_id,
        project: r.project,
        kind: r.kind as RemedyKind,
        cause: r.cause as RemedyCause,
        guards: { documented: r.documented, undocumented: r.undocumented },
        fix: r.fix as LessonFix,
        prUrl: r.pr_url,
        mergedAt: r.merged_at,
        before: { misses: r.before_misses, returns: r.before_returns },
        after:
          r.after_misses === null || r.after_returns === null
            ? null
            : { misses: r.after_misses, returns: r.after_returns },
      });
    }
    return out;
  }

  recordHarnessDay(day: string, version: string, retentionDays: number): void {
    const keepFrom = new Date(Date.parse(`${day}T00:00:00Z`) - retentionDays * 86_400_000).toISOString().slice(0, 10);
    const write = this.ctx.db.transaction(() => {
      this.ctx.prep(`INSERT OR IGNORE INTO pool_harness_days (day, version) VALUES (?, ?)`).run(day, version);
      this.ctx.prep(`DELETE FROM pool_harness_days WHERE day < ?`).run(keepFrom);
    });
    write();
  }

  listHarnessDaysSince(day: string): { day: string; version: string }[] {
    return this.ctx
      .prep(`SELECT day, version FROM pool_harness_days WHERE day >= ? ORDER BY day ASC, version ASC`)
      .all(day) as { day: string; version: string }[];
  }

  getPublication(kind: PoolClockKind): PoolPublication {
    const row = this.ctx.prep(`SELECT * FROM pool_publications WHERE kind=?`).get(kind) as PublicationRow | undefined;
    if (!row) return { kind, contentHash: null, publishedAt: null, dirty: false, checkedAt: null };
    return {
      kind,
      contentHash: row.content_hash,
      publishedAt: row.published_at,
      dirty: row.dirty === 1,
      checkedAt: row.checked_at,
    };
  }

  markPoolDirty(kind: PoolClockKind): void {
    this.ctx
      .prep(
        `INSERT INTO pool_publications (kind, content_hash, published_at, dirty, checked_at)
         VALUES (?, NULL, NULL, 1, NULL)
         ON CONFLICT(kind) DO UPDATE SET dirty = 1`,
      )
      .run(kind);
  }

  recordPoolPublish(kind: PoolClockKind, contentHash: string): void {
    const at = this.ctx.now();
    this.ctx
      .prep(
        `INSERT INTO pool_publications (kind, content_hash, published_at, dirty, checked_at)
         VALUES (?, ?, ?, 0, ?)
         ON CONFLICT(kind) DO UPDATE SET
           content_hash = excluded.content_hash,
           published_at = excluded.published_at,
           dirty = 0,
           checked_at = excluded.checked_at`,
      )
      .run(kind, contentHash, at, at);
  }

  recordPoolChecked(kind: PoolClockKind): void {
    this.ctx
      .prep(
        `INSERT INTO pool_publications (kind, content_hash, published_at, dirty, checked_at)
         VALUES (?, NULL, NULL, 0, ?)
         ON CONFLICT(kind) DO UPDATE SET checked_at = excluded.checked_at, dirty = 0`,
      )
      .run(kind, this.ctx.now());
  }
}

type PoolDigestSection =
  | 'phase'
  | 'cause'
  | 'check'
  | 'unaccounted'
  | 'unmeasured'
  | 'usage'
  | 'throughput'
  | 'choice'
  | 'rule'
  | 'version'
  | 'fault';

export interface PoolDigestMirrorRow {
  fleetId: string;
  project: string;
  day: string;
  section: PoolDigestSection;
  key: string;
  count: number;
  costUsd: number | null;
  partial: boolean;
}

export interface PoolWeekMirrorRow {
  fleetId: string;
  project: string;
  week: PoolWeek;
}

interface WeekRow {
  fleet_id: string;
  project: string;
  week_to: string;
  body: string;
}

export interface PoolLessonMirrorRow extends PoolLessonRow {
  fleetId: string;
  project: string;
}

interface LessonRow {
  fleet_id: string;
  project: string;
  kind: string;
  cause: string;
  documented: number;
  undocumented: number;
  fix: string;
  pr_url: string;
  merged_at: string;
  before_misses: number;
  before_returns: number;
  after_misses: number | null;
  after_returns: number | null;
}

interface DigestRow {
  fleet_id: string;
  project: string;
  day: string;
  section: string;
  key: string;
  count: number;
  cost_usd: number | null;
  partial: number;
}

interface FleetRow {
  fleet_id: string;
  project: string | null;
  digest_at: string | null;
  ahead: number;
  behind: number;
  seen_at: string;
}

interface PublicationRow {
  kind: string;
  content_hash: string | null;
  published_at: string | null;
  dirty: number;
  checked_at: string | null;
}

function digestSections(document: PoolDigestDocument): [PoolDigestSection, readonly PoolDigestRow[]][] {
  const poolable = new Set(document.poolableThroughput);
  return [
    ['phase', document.byPhase],
    ['cause', document.byCause],
    ['check', document.byCheck],
    ['unaccounted', document.unaccounted],
    ['unmeasured', document.unmeasured],
    ['usage', document.byUsage],
    ['choice', document.byChoice],
    ['rule', document.byRule],
    ['version', document.byVersion],
    ['fault', document.byFault.filter((row) => isFaultCode(row.key))],
    // Only the measures the publishing fleet declared its own reach the mirror: a
    // slice its provider did not filter to it is the repository's, seen by every
    // fleet watching that repository, and summed it would count watchers rather than
    // work. The declaration is the publisher's because only it knows what scoped its
    // world. Cutting here rather than in the fold makes a reader that forgot the rule
    // unreachable, which is what `byCheck` does with its project argument.
    // -> docs/spec/pool.md
    ['throughput', document.byThroughput.filter((row) => poolable.has(row.key))],
  ];
}
