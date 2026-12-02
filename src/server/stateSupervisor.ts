import type { Config } from '../config/config.js';
import type { Store } from '../store/store.js';
import type { Supervisor } from '../types.js';
import type { SupervisorGoalPayload, SupervisorLine, SupervisorSection } from '../wire.js';

// → docs/spec/06-feed.md#streaming

export const SECTION_FEED_ROWS = 200;

const GOAL_FEED_ROWS = 100;

function supervisorLine(store: Store, supervisor: Supervisor): SupervisorLine {
  const timers = store.supervisor.pendingTimers(supervisor.goal);
  return {
    goal: supervisor.goal,
    status: supervisor.status,
    lastWakeAt: supervisor.lastWakeAt,
    turns: supervisor.turns,
    failedWakes: supervisor.failedWakes,
    nextTimerAt: timers[0]?.dueAt ?? null,
    pendingPicks: store.supervisor.countPendingPicks(supervisor.goal),
  };
}

export function supervisorSection(store: Store, config: Pick<Config, 'decider'>): SupervisorSection {
  if (config.decider !== 'supervisor') return { decider: config.decider, feed: [], supervisors: [] };
  return {
    decider: config.decider,
    feed: store.supervisor.listFeed({ limit: SECTION_FEED_ROWS }),
    supervisors: store.supervisor.list().map((s) => supervisorLine(store, s)),
  };
}

export function supervisorGoal(store: Store, goal: number): SupervisorGoalPayload {
  const supervisor = store.supervisor.get(goal);
  return {
    goal,
    line: supervisor === null ? null : supervisorLine(store, supervisor),
    picks: store.supervisor.pendingPicks(goal),
    timers: store.supervisor.pendingTimers(goal),
    proofPlan: store.supervisor.newestProofPlan(goal),
    evidence: store.supervisor.listEvidence(goal),
    feed: store.supervisor.listFeed({ limit: GOAL_FEED_ROWS, goal }),
  };
}
