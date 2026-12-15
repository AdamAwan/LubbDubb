import type { SupervisorSection } from '../types.js';

// → docs/spec/supervisor.md#budget

export const MINUTE_MS = 60_000;
export const WINDOW_MINUTES = 60;
const GROUP_GAP_MINUTES = 5;
const MOST_GROUPS = 3;
export const SOON_MINUTES = 10;

export interface RefillGroup {
  fromMin: number;
  toMin: number;
  count: number;
}

export interface WakeRefill {
  left: number;
  perHour: number;
  /** Minutes until the next spent wake comes back; null when none is out. */
  nextInMin: number | null;
  /** How many come back in each minute of the next hour. */
  columns: number[];
  groups: RefillGroup[];
  /** When the last spent wake comes back. */
  allBackAt: string | null;
}

function minutesFrom(now: number, iso: string): number {
  return Math.max(0, Math.min(WINDOW_MINUTES - 1, Math.floor((Date.parse(iso) - now) / MINUTE_MS)));
}

function grouped(minutes: number[]): RefillGroup[] {
  const groups: RefillGroup[] = [];
  for (const m of minutes) {
    const last = groups.at(-1);
    const crossesSoon = last !== undefined && last.toMin < SOON_MINUTES && m >= SOON_MINUTES;
    if (last !== undefined && !crossesSoon && (m - last.toMin <= GROUP_GAP_MINUTES || groups.length === MOST_GROUPS)) {
      last.toMin = m;
      last.count++;
    } else groups.push({ fromMin: m, toMin: m, count: 1 });
  }
  return groups;
}

/** When the fleet's spent wakes come back, read for the cockpit. */
export function wakeRefill(budget: SupervisorSection['budget'], now: number): WakeRefill {
  const back = budget.fleetWakesBack.filter((iso) => Date.parse(iso) > now);
  const minutes = back.map((iso) => minutesFrom(now, iso));
  const columns = new Array<number>(WINDOW_MINUTES).fill(0);
  for (const m of minutes) columns[m]!++;
  return {
    left: Math.max(0, budget.fleetWakesPerHour - back.length),
    perHour: budget.fleetWakesPerHour,
    nextInMin: minutes.length === 0 ? null : minutes[0]! + 1,
    columns,
    groups: grouped(minutes),
    allBackAt: back.at(-1) ?? null,
  };
}
