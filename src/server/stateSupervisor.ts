import type { Config } from '../config/config.js';
import type { Store } from '../store/store.js';
import type { Supervisor } from '../types.js';
import type { SupervisorGoalPayload, SupervisorLine, SupervisorSection } from '../wire.js';

// → docs/spec/06-feed.md#streaming

export const SECTION_FEED_ROWS = 200;

const GOAL_FEED_ROWS = 100;

const GOAL_WAKES = 50;

const SECTION_TIMERS = 20;

const HOUR_MS = 3_600_000;

function hourAgo(): string {
  return new Date(Date.now() - HOUR_MS).toISOString();
}

function supervisorLine(store: Store, supervisor: Supervisor): SupervisorLine {
  const timers = store.supervisor.pendingTimers(supervisor.goal);
  return {
    goal: supervisor.goal,
    status: supervisor.status,
    lastWakeAt: supervisor.lastWakeAt,
    turns: supervisor.turns,
    sessionTurns: supervisor.sessionTurns,
    failedWakes: supervisor.failedWakes,
    nextTimerAt: timers[0]?.dueAt ?? null,
    pendingPicks: store.supervisor.countPendingPicks(supervisor.goal),
    wakesThisHour: store.supervisor.countWakesSince(supervisor.goal, hourAgo()),
    queuedEvents: store.supervisor.countUndeliveredEvents(supervisor.goal),
    lastWord: store.supervisor.lastWord(supervisor.goal),
  };
}

export function supervisorSection(store: Store, config: Pick<Config, 'supervisor'>): SupervisorSection {
  const { maxWakes, wakesPerHour, fleetWakesPerHour, turnsPerSession } = config.supervisor;
  return {
    feed: store.supervisor.listFeed({ limit: SECTION_FEED_ROWS }),
    supervisors: store.supervisor.list().map((s) => supervisorLine(store, s)),
    budget: {
      maxWakes,
      wakesPerHour,
      fleetWakesPerHour,
      fleetWakesThisHour: store.supervisor.countWakesSince(null, hourAgo()),
      turnsPerSession,
    },
    timers: store.supervisor.allPendingTimers(SECTION_TIMERS),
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
    notes: supervisor?.notes ?? '',
    wakes: store.supervisor.listWakes(goal, GOAL_WAKES),
    sessions: store.supervisor.listSessions(goal),
  };
}
