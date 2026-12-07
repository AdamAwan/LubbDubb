import type { Config } from '../config/config.js';
import type { Store } from '../store/store.js';
import type { FeatureQuestion, GoalEvidence, ModuleQuestion, Supervisor, SupervisorSession } from '../types.js';
import { FLEET_GOAL, isIssueKey } from '../supervisor/fleet.js';
import { moduleKey } from '../supervisor/module/moduleKey.js';
import { QUESTION_WAIT_MS } from '../supervisor/feature/features.js';
import { mediaKind } from '../validation/media.js';
import type { EvidenceCaptureSigner } from './routes/artifacts.js';
import { signed } from './stateEnvironmentViews.js';
import type {
  FeatureSupervisorLine,
  GoalEvidenceView,
  GoalSupervisorLine,
  ModuleSupervisorLine,
  SupervisorGoalPayload,
  SupervisorLine,
  SupervisorSection,
  WaitingQuestion,
} from '../wire.js';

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

/** → docs/spec/24-module-supervisor.md#waiting-questions */
function waiting(question: FeatureQuestion | ModuleQuestion): WaitingQuestion {
  return {
    id: question.id,
    feature: question.feature,
    goal: question.goal,
    prompt: question.prompt,
    options: question.options,
    recommend: question.recommend,
    reason: question.reason,
    note: 'note' in question ? question.note : null,
    createdAt: question.createdAt,
    passesOnAt: new Date(Date.parse(question.createdAt) + QUESTION_WAIT_MS).toISOString(),
  };
}

type ModuleConfig = Pick<Config, 'supervisor'>;

/** The extension answered that this feature is in no module; false where modules are off or it was never asked. → docs/spec/24-module-supervisor.md#in-no-module */
function inNoModule(store: Store, config: ModuleConfig, feature: number | null): boolean {
  if (feature === null || !config.supervisor.module || !config.supervisor.moduleExtension) return false;
  return store.modules.moduleOf(feature)?.module === null;
}

/** → docs/spec/24-module-supervisor.md#a-goal-with-no-feature */
function placedModule(store: Store, config: ModuleConfig, goal: number): string | null {
  if (!config.supervisor.module || !config.supervisor.moduleExtension) return null;
  const parent = store.world.getWorldBaseline()?.issues.find((i) => i.number === goal)?.parent ?? null;
  return parent === null ? (store.modules.goalModuleOf(goal)?.module ?? null) : null;
}

function goalLine(store: Store, config: ModuleConfig, supervisor: Supervisor): GoalSupervisorLine {
  const feature = store.features.featureOf(supervisor.goal)?.feature ?? null;
  return {
    ...supervisorLine(store, supervisor),
    noModule: inNoModule(store, config, feature),
    placedModule: placedModule(store, config, supervisor.goal),
  };
}

function fleetLine(store: Store): SupervisorLine | null {
  const fleet = store.supervisor.get(FLEET_GOAL);
  return fleet === null ? null : supervisorLine(store, fleet);
}

/** Every live feature supervisor, its notes and goals, read only. → docs/spec/22-feature-supervisor.md#in-the-cockpit */
function featureLines(store: Store, config: ModuleConfig): FeatureSupervisorLine[] {
  const issues = store.world.getWorldBaseline()?.issues ?? [];
  return store.supervisor
    .list()
    .filter((s) => store.features.isFeature(s.goal))
    .map((s) => ({
      ...supervisorLine(store, s),
      title: issues.find((i) => i.number === s.goal)?.title ?? null,
      noModule: inNoModule(store, config, s.goal),
      notes: s.notes,
      case: store.supervisor.getCase(s.goal),
      goals: store.features.goalsOf(s.goal).filter((g) => {
        const row = store.supervisor.get(g);
        return row !== null && row.status !== 'retired';
      }),
      questions: store.features.openQuestions(s.goal).map(waiting),
    }));
}

/** Every module supervisor born, its notes and features, read only. → docs/spec/24-module-supervisor.md#in-the-cockpit */
function moduleLines(store: Store): ModuleSupervisorLine[] {
  return store.modules.list().flatMap((module) => {
    const row = store.supervisor.get(moduleKey(module.id));
    if (row === null) return [];
    return [
      {
        ...supervisorLine(store, row),
        name: module.name,
        doc: module.doc,
        notes: row.notes,
        case: store.supervisor.getCase(row.goal),
        features: store.modules.featuresOf(module.id).filter((f) => {
          const feature = store.supervisor.get(f);
          return feature !== null && feature.status !== 'retired' && store.features.isFeature(f);
        }),
        questions: store.modules.openQuestions(module.id).map(waiting),
      },
    ];
  });
}

export function supervisorSection(store: Store, config: ModuleConfig): SupervisorSection {
  const { maxWakes, wakesPerHour, fleetWakesPerHour, featureWakesPerHour, moduleWakesPerHour, turnsPerSession } =
    config.supervisor;
  return {
    feed: store.supervisor.listFeed({ limit: SECTION_FEED_ROWS }),
    supervisors: store.supervisor
      .list()
      .filter((s) => isIssueKey(s.goal) && !store.features.isFeature(s.goal))
      .map((s) => goalLine(store, config, s)),
    fleet: fleetLine(store),
    features: featureLines(store, config),
    modules: moduleLines(store),
    budget: {
      maxWakes,
      wakesPerHour,
      fleetWakesPerHour,
      fleetWakesThisHour: store.supervisor.countWakesSince(null, hourAgo()),
      featureWakesPerHour,
      moduleWakesPerHour,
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
