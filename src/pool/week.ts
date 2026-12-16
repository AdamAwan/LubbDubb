import type { InsightsPage, PoolWeek } from '../types.js';

// → docs/spec/pool.md#the-week

/** The counts, durations and closed keys of this fleet's Insights week: nothing on the page that names a goal, a person or a check. */
export function poolWeekOf(page: InsightsPage): PoolWeek {
  const { vitals } = page;
  return {
    to: page.window.to,
    vitals: {
      askWaitMs: vitals.askWaitMs.now,
      asksSettled: vitals.askWaitMs.answered,
      merged: vitals.mergedClean.merged,
      mergedClean: vitals.mergedClean.clean,
      agentMsPerShippedGoal: vitals.agentMsPerShippedGoal.now,
      costPerShippedGoalUsd: vitals.agentMsPerShippedGoal.costUsd,
      due: vitals.shippedChecked.due,
      checked: vitals.shippedChecked.checked,
      runsOutBeforeReset: vitals.allowanceRunsOut.beforeReset,
    },
    asks: page.asks.kinds.map((k) => ({
      key: k.key,
      settled: k.settled,
      suggested: k.suggested,
      taken: k.taken,
      medianMs: k.medianMs,
      slowMs: k.slowMs,
      open: k.open,
    })),
    supervisors: page.supervisors.map((s) => ({
      level: s.level,
      supervisors: s.supervisors,
      wakes: s.wakes,
      acted: s.acted,
      costUsd: s.costUsd,
      idleCostUsd: s.idleCostUsd,
    })),
  };
}
