import type { Config } from '../config/config.js';
import type { Store } from '../store/store.js';
import type { GoalEvidence, Supervisor, SupervisorSession } from '../types.js';
import { FLEET_GOAL, isFleet } from '../supervisor/fleet.js';
import { mediaKind } from '../validation/media.js';
import type { EvidenceCaptureSigner } from './routes/artifacts.js';
import { signed } from './stateEnvironmentViews.js';
import type { GoalEvidenceView, SupervisorGoalPayload, SupervisorLine, SupervisorSection } from '../wire.js';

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

function fleetLine(store: Store): SupervisorLine | null {
  const fleet = store.supervisor.get(FLEET_GOAL);
  return fleet === null ? null : supervisorLine(store, fleet);
}

export function supervisorSection(store: Store, config: Pick<Config, 'supervisor'>): SupervisorSection {
  const { maxWakes, wakesPerHour, fleetWakesPerHour, turnsPerSession } = config.supervisor;
  return {
    feed: store.supervisor.listFeed({ limit: SECTION_FEED_ROWS }),
    supervisors: store.supervisor
      .list()
      .filter((s) => !isFleet(s.goal))
      .map((s) => supervisorLine(store, s)),
    fleet: fleetLine(store),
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

export function supervisorGoal(store: Store, goal: number, signer?: EvidenceCaptureSigner): SupervisorGoalPayload {
  const supervisor = store.supervisor.get(goal);
  return {
    goal,
    line: supervisor === null ? null : supervisorLine(store, supervisor),
    picks: store.supervisor.pendingPicks(goal),
    timers: store.supervisor.pendingTimers(goal),
    proofPlan: store.supervisor.newestProofPlan(goal),
    evidence: store.supervisor.listEvidence(goal).map((e) => evidenceView(e, signer)),
    feed: store.supervisor.listFeed({ limit: GOAL_FEED_ROWS, goal }),
    notes: supervisor?.notes ?? '',
    wakes: store.supervisor.listWakes(goal, GOAL_WAKES),
    sessions: goalSessions(store, goal),
  };
}

function evidenceView(row: GoalEvidence, signer?: EvidenceCaptureSigner): GoalEvidenceView {
  if (row.capture === null) return { ...row, captureUrl: null, captureKind: null };
  const url = signed(`/validation-captures/evidence/${row.goal}/${row.id}`, signer?.(row.goal, row.id));
  return { ...row, captureUrl: url, captureKind: mediaKind(row.capture) };
}

/** A goal's sessions, newest first; wakes from before the session was recorded fall back to the supervisor's own. */
export function goalSessions(store: Store, goal: number): SupervisorSession[] {
  const sessions = store.supervisor.listSessions(goal);
  if (sessions.length > 0) return sessions;
  const supervisor = store.supervisor.get(goal);
  if (supervisor?.sessionId == null || supervisor.lastWakeAt === null) return [];
  const at = supervisor.lastWakeAt;
  return [{ sessionId: supervisor.sessionId, wakes: supervisor.sessionTurns, firstAt: at, lastAt: at }];
}
