import type { AccountRateLimits } from '../types.js';
import { roundUsd } from './issueSpend.js';

// → docs/spec/25-insights.md

const FIT_MS = 48 * 3_600_000;

const MIN_FIT_READINGS = 3;

export interface AllowanceProjection {
  usedPercentage: number;
  capturedAt: string;
  resetsAt: string | null;
  ratePerHour: number | null;
  exhaustsAt: string | null;
  beforeReset: boolean | null;
  fittedFrom: number;
}

export function allowanceRunway(weekReadings: readonly AccountRateLimits[], now: number): AllowanceProjection | null {
  const withWeek = weekReadings.filter((r) => r.sevenDay !== null);
  const latest = withWeek.at(-1);
  if (latest === undefined || latest.sevenDay === null) return null;

  const fit = sinceLastReset(withWeek.filter((r) => now - Date.parse(r.capturedAt) <= FIT_MS));

  const first = fit[0];
  const usedPercentage = latest.sevenDay.usedPercentage;
  const resetsAt = latest.sevenDay.resetsAt;
  const base: AllowanceProjection = {
    usedPercentage,
    capturedAt: latest.capturedAt,
    resetsAt,
    ratePerHour: null,
    exhaustsAt: null,
    beforeReset: null,
    fittedFrom: fit.length,
  };
  if (fit.length < MIN_FIT_READINGS || first === undefined) return base;

  const hours = (Date.parse(latest.capturedAt) - Date.parse(first.capturedAt)) / 3_600_000;
  const rise = usedPercentage - (first.sevenDay?.usedPercentage ?? 0);
  if (hours <= 0 || rise <= 0) return base;

  const ratePerHour = rise / hours;
  const exhaustsAt = new Date(now + ((100 - usedPercentage) / ratePerHour) * 3_600_000).toISOString();
  return {
    ...base,
    ratePerHour: roundUsd(ratePerHour),
    exhaustsAt,
    beforeReset: resetsAt === null ? null : Date.parse(exhaustsAt) < Date.parse(resetsAt),
  };
}

function sinceLastReset(fit: AccountRateLimits[]): AccountRateLimits[] {
  for (let i = fit.length - 1; i > 0; i--) {
    const used = fit[i]?.sevenDay?.usedPercentage ?? 0;
    const before = fit[i - 1]?.sevenDay?.usedPercentage ?? 0;
    if (used < before) return fit.slice(i);
  }
  return fit;
}
