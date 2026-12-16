import { askSortLabel } from '../insights/askRecords.js';
import { median } from '../insights/agentTime.js';
import { faultCodeLabel, isFaultCode } from '../insights/faultCodes.js';
import { featureLabel, isFeatureEvent } from '../insights/featureUse.js';
import { roundUsd } from '../insights/issueSpend.js';
import { PHASE_ORDER, type SpendPhase } from '../insights/spendInsights.js';
import { USAGE_SUBJECTS } from '../usage/events.js';
import { DAY_MS, utcDay } from '../primitives.js';
import type { PoolDigestMirrorRow, PoolWeekMirrorRow } from '../store/pool.js';
import type {
  PoolAskRow,
  PoolDigestDocument,
  PoolDigestRow,
  PoolFaultRow,
  PoolFeatureRow,
  PoolFleetReading,
  PoolInsights,
  PoolShare,
  PoolSpendRow,
  PoolSpread,
  PoolSupervisorRow,
  PoolWeek,
  SupervisorLevel,
} from '../types.js';
import { poolPhaseLabel } from './aggregate.js';

// → docs/spec/insights.md#across-the-pool

const WINDOW_DAYS = 7;
const LEVELS: readonly SupervisorLevel[] = ['goal', 'feature', 'module', 'fleet'];

interface FleetFigures {
  fleetId: string;
  project: string;
  rows: { section: string; key: string; count: number; costUsd: number | null }[];
  week: PoolWeek | null;
}

/**
 * Every Insights question answered from every fleet counted: this one, from the document it last
 * derived, and each mirrored fleet that is not stale, ahead or behind. The mirror never holds this
 * fleet's own rows, so it is added here once and only here.
 */
export function buildPoolInsights(input: {
  own: PoolDigestDocument;
  fleets: readonly PoolFleetReading[];
  rows: readonly PoolDigestMirrorRow[];
  weeks: readonly PoolWeekMirrorRow[];
  now: string;
}): PoolInsights {
  const days = windowDays(input.now);
  const others = new Map<string, FleetFigures>();
  const figures = (fleetId: string, project: string): FleetFigures => {
    const known = others.get(fleetId);
    if (known !== undefined) return known;
    const made: FleetFigures = { fleetId, project, rows: [], week: null };
    others.set(fleetId, made);
    return made;
  };
  const counted = new Set(
    input.fleets
      .filter((f) => !f.stale && !f.ahead && !f.behind && f.fleetId !== input.own.fleetId)
      .map((f) => f.fleetId),
  );
  for (const r of input.rows) {
    if (counted.has(r.fleetId) && days.has(r.day)) figures(r.fleetId, r.project).rows.push(r);
  }
  for (const w of input.weeks) if (counted.has(w.fleetId)) figures(w.fleetId, w.project).week = w.week;

  const you = ownFigures(input.own, days);
  const all = [you, ...others.values()];
  const listed = input.fleets.filter((f) => f.fleetId !== input.own.fleetId);
  return {
    fleetId: input.own.fleetId,
    fleets: all.length,
    projects: new Set(all.map((f) => f.project)).size,
    behind: listed.filter((f) => f.behind).length,
    ahead: listed.filter((f) => f.ahead).length,
    stale: listed.filter((f) => f.stale && !f.behind && !f.ahead).length,
    vitals: vitalsOf(all, you),
    faults: faultsOf(all, you),
    features: featuresOf(all, you),
    asks: asksOf(all, you),
    supervisors: supervisorsOf(all, you),
    spend: spendOf(all, you),
    unmeasured: sum(all.flatMap((f) => f.rows.filter((r) => r.section === 'unmeasured').map((r) => r.count))),
  };
}

/** The seven UTC days ending today: the days a digest row of the Insights week falls on. */
function windowDays(now: string): Set<string> {
  const end = Date.parse(now);
  return new Set(Array.from({ length: WINDOW_DAYS }, (_, i) => utcDay(new Date(end - i * DAY_MS).toISOString())));
}

function ownFigures(own: PoolDigestDocument, days: ReadonlySet<string>): FleetFigures {
  const sections: [string, readonly PoolDigestRow[]][] = [
    ['phase', own.byPhase],
    ['unmeasured', own.unmeasured],
    ['usage', own.byUsage],
    ['fault', own.byFault.filter((r) => isFaultCode(r.key))],
  ];
  return {
    fleetId: own.fleetId,
    project: own.project,
    rows: sections.flatMap(([section, rows]) =>
      rows.filter((r) => days.has(r.day)).map((r) => ({ section, key: r.key, count: r.count, costUsd: r.costUsd })),
    ),
    week: own.week,
  };
}

function byKey(f: FleetFigures, section: string): Map<string, { count: number; costUsd: number }> {
  const out = new Map<string, { count: number; costUsd: number }>();
  for (const r of f.rows) {
    if (r.section !== section) continue;
    const cell = out.get(r.key) ?? { count: 0, costUsd: 0 };
    cell.count += r.count;
    cell.costUsd += r.costUsd ?? 0;
    out.set(r.key, cell);
  }
  return out;
}

function spread(all: readonly FleetFigures[], you: FleetFigures, of: (w: PoolWeek) => number | null): PoolSpread {
  const values = all.flatMap((f) => {
    const v = f.week === null ? null : of(f.week);
    return v === null ? [] : [v];
  });
  return {
    median: median(values),
    low: values.length === 0 ? null : Math.min(...values),
    high: values.length === 0 ? null : Math.max(...values),
    fleets: values.length,
    you: you.week === null ? null : of(you.week),
  };
}

function share(
  all: readonly FleetFigures[],
  you: FleetFigures,
  of: (w: PoolWeek) => { part: number; whole: number } | null,
): PoolShare {
  const each = all.flatMap((f) => {
    const v = f.week === null ? null : of(f.week);
    return v === null || v.whole === 0 ? [] : [v];
  });
  return {
    part: sum(each.map((v) => v.part)),
    whole: sum(each.map((v) => v.whole)),
    fleets: each.length,
    you: you.week === null ? null : of(you.week),
  };
}

function vitalsOf(all: readonly FleetFigures[], you: FleetFigures): PoolInsights['vitals'] {
  return {
    askWaitMs: spread(all, you, (w) => w.vitals.askWaitMs),
    mergedClean: share(all, you, (w) => ({ part: w.vitals.mergedClean, whole: w.vitals.merged })),
    agentMsPerShippedGoal: spread(all, you, (w) => w.vitals.agentMsPerShippedGoal),
    costPerShippedGoalUsd: spread(all, you, (w) => w.vitals.costPerShippedGoalUsd),
    shippedChecked: share(all, you, (w) => ({ part: w.vitals.checked, whole: w.vitals.due })),
    runsOut: share(all, you, (w) =>
      w.vitals.runsOutBeforeReset === null ? null : { part: w.vitals.runsOutBeforeReset ? 1 : 0, whole: 1 },
    ),
  };
}

function faultsOf(all: readonly FleetFigures[], you: FleetFigures): PoolFaultRow[] {
  const rows = new Map<string, PoolFaultRow>();
  for (const f of all) {
    for (const [code, { count }] of byKey(f, 'fault')) {
      const row = rows.get(code) ?? { code, label: faultCodeLabel(code), times: 0, fleets: 0, you: 0 };
      row.times += count;
      row.fleets += 1;
      if (f === you) row.you = count;
      rows.set(code, row);
    }
  }
  return [...rows.values()].sort((a, b) => b.fleets - a.fleets || b.times - a.times || a.code.localeCompare(b.code));
}

function featuresOf(all: readonly FleetFigures[], you: FleetFigures): PoolFeatureRow[] {
  const rows = new Map<string, PoolFeatureRow>(
    USAGE_SUBJECTS.map((subject) => [subject, { subject, label: featureLabel(subject), uses: 0, fleets: 0, you: 0 }]),
  );
  for (const f of all) {
    const uses = new Map<string, number>();
    for (const [key, { count }] of byKey(f, 'usage')) {
      const [subject = '', verb = ''] = key.split('.');
      if (isFeatureEvent(subject, verb)) uses.set(subject, (uses.get(subject) ?? 0) + count);
    }
    for (const [subject, count] of uses) {
      const row = rows.get(subject)!;
      row.uses += count;
      row.fleets += 1;
      if (f === you) row.you = count;
    }
  }
  return [...rows.values()].sort((a, b) => b.fleets - a.fleets || b.uses - a.uses || a.label.localeCompare(b.label));
}

function asksOf(all: readonly FleetFigures[], you: FleetFigures): PoolAskRow[] {
  const keys = new Set(all.flatMap((f) => f.week?.asks.map((a) => a.key) ?? []));
  return [...keys]
    .map((key) => {
      const of = (w: PoolWeek) => w.asks.find((a) => a.key === key) ?? null;
      const each = all.flatMap((f) => {
        const a = f.week === null ? null : of(f.week);
        return a === null ? [] : [a];
      });
      const mine = you.week === null ? null : of(you.week);
      return {
        key,
        label: askSortLabel(key) ?? key,
        settled: sum(each.map((a) => a.settled)),
        suggested: sum(each.map((a) => a.suggested)),
        taken: sum(each.map((a) => a.taken)),
        wait: spread(all, you, (w) => of(w)?.medianMs ?? null),
        you: mine === null ? null : { settled: mine.settled, suggested: mine.suggested, taken: mine.taken },
      };
    })
    .sort((a, b) => (b.wait.median ?? -1) - (a.wait.median ?? -1) || a.label.localeCompare(b.label));
}

function supervisorsOf(all: readonly FleetFigures[], you: FleetFigures): PoolSupervisorRow[] {
  return LEVELS.flatMap((level) => {
    const each = all.flatMap((f) => {
      const s = f.week?.supervisors.find((x) => x.level === level);
      return s === undefined || s.wakes === 0 ? [] : [s];
    });
    if (each.length === 0) return [];
    const mine = you.week?.supervisors.find((x) => x.level === level);
    return [
      {
        level,
        fleets: each.length,
        wakes: sum(each.map((s) => s.wakes)),
        acted: sum(each.map((s) => s.acted)),
        costUsd: roundUsd(sum(each.map((s) => s.costUsd))),
        idleCostUsd: roundUsd(sum(each.map((s) => s.idleCostUsd))),
        you:
          mine === undefined
            ? null
            : { wakes: mine.wakes, acted: mine.acted, costUsd: mine.costUsd, idleCostUsd: mine.idleCostUsd },
      },
    ];
  });
}

function spendOf(all: readonly FleetFigures[], you: FleetFigures): PoolSpendRow[] {
  const mine = byKey(you, 'phase');
  return PHASE_ORDER.map((phase: SpendPhase) => {
    const cells = all.map((f) => byKey(f, 'phase').get(phase)).filter((c) => c !== undefined);
    return {
      phase,
      label: poolPhaseLabel(phase),
      costUsd: roundUsd(sum(cells.map((c) => c.costUsd))),
      runs: sum(cells.map((c) => c.count)),
      you: mine.has(phase) ? roundUsd(mine.get(phase)!.costUsd) : null,
    };
  }).filter((r) => r.runs > 0 || r.costUsd > 0);
}

function sum(values: readonly number[]): number {
  return values.reduce((n, v) => n + v, 0);
}
