import type { Config } from '../config/config.js';
import type { Store } from '../store/store.js';
import type { FeatureQuestion, GoalEvidence, ModuleQuestion, Supervisor, SupervisorSession } from '../types.js';
import { FLEET_GOAL, isIssueKey, isReserved } from '../supervisor/fleet.js';
import { moduleKey } from '../supervisor/module/moduleKey.js';
import { QUESTION_WAIT_MS } from '../supervisor/feature/features.js';
import { budgetWindow, fleetWakesBack } from '../supervisor/wakeBudget.js';
import { mediaKind } from '../validation/media.js';
import type { EvidenceCaptureSigner } from './routes/artifacts.js';
import { localQueueEntryView, type LocalCaptureFiles } from './routes/localQueue.js';
import { prState } from '../pr/prHealth.js';
import { prGoals } from '../supervisor/sources.js';
import { signed } from './stateEnvironmentViews.js';
import type {
  FeatureSupervisorLine,
  GoalEvidenceView,
  GoalSupervisorLine,
  ModuleSupervisorLine,
  PlacedGoal,
  PreviewView,
  SupervisorGoalPayload,
  SupervisorLine,
  SupervisorSection,
  WaitingQuestion,
} from '../wire.js';

// → docs/spec/feed.md#streaming

export const SECTION_FEED_ROWS = 200;

const GOAL_FEED_ROWS = 100;

const GOAL_WAKES = 50;

const SECTION_TIMERS = 20;

function supervisorLine(store: Store, supervisor: Supervisor, since: string): SupervisorLine {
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
    wakesThisHour: store.supervisor.countWakesSince(supervisor.goal, since),
    queuedEvents: store.supervisor.countUndeliveredEvents(supervisor.goal),
    lastWord: store.supervisor.lastWord(supervisor.goal, isReserved(supervisor.goal)),
  };
}

/** → docs/spec/module-supervisor.md#waiting-questions */
function waiting(question: FeatureQuestion | ModuleQuestion): WaitingQuestion {
  return {
    id: question.id,
    feature: question.feature,
    goal: question.goal,
    prompt: question.prompt,
    options: question.options,
    recommend: question.recommend,
    recommendWhy: question.recommendWhy,
    reason: question.reason,
    note: 'note' in question ? question.note : null,
    createdAt: question.createdAt,
    passesOnAt: new Date(Date.parse(question.createdAt) + QUESTION_WAIT_MS).toISOString(),
  };
}

type ModuleConfig = Pick<Config, 'supervisor'>;

/** The extension answered that this feature is in no module; false where modules are off or it was never asked. → docs/spec/module-supervisor.md#in-no-module */
function inNoModule(store: Store, config: ModuleConfig, feature: number | null): boolean {
  if (feature === null || !config.supervisor.module || !config.supervisor.moduleExtension) return false;
  return store.modules.moduleOf(feature)?.module === null;
}

function goalLine(store: Store, config: ModuleConfig, supervisor: Supervisor, since: string): GoalSupervisorLine {
  const feature = store.features.featureOf(supervisor.goal)?.feature ?? null;
  return {
    ...supervisorLine(store, supervisor, since),
    noModule: inNoModule(store, config, feature),
    questions: store.features.openQuestions(supervisor.goal).map(waiting),
  };
}

/** → docs/spec/module-supervisor.md#a-goal-with-no-feature */
function placedGoals(store: Store, config: ModuleConfig): PlacedGoal[] {
  if (!config.supervisor.module || !config.supervisor.moduleExtension) return [];
  const parented = new Set(
    (store.world.getWorldBaseline()?.issues ?? []).filter((i) => (i.parent ?? null) !== null).map((i) => i.number),
  );
  return store.modules.placedGoals().filter((p) => !parented.has(p.goal));
}

function fleetLine(store: Store, since: string): SupervisorLine | null {
  const fleet = store.supervisor.get(FLEET_GOAL);
  return fleet === null ? null : supervisorLine(store, fleet, since);
}

/** Every live feature supervisor, its notes and goals, read only. → docs/spec/feature-supervisor.md#in-the-cockpit */
function featureLines(store: Store, config: ModuleConfig, since: string): FeatureSupervisorLine[] {
  const issues = store.world.getWorldBaseline()?.issues ?? [];
  return store.supervisor
    .list()
    .filter((s) => store.features.isFeature(s.goal))
    .map((s) => ({
      ...supervisorLine(store, s, since),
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

/** Every module supervisor born, its notes and features, read only. → docs/spec/module-supervisor.md#in-the-cockpit */
function moduleLines(store: Store, since: string): ModuleSupervisorLine[] {
  return store.modules.list().flatMap((module) => {
    const row = store.supervisor.get(moduleKey(module.id));
    if (row === null) return [];
    return [
      {
        ...supervisorLine(store, row, since),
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
  const counted = budgetWindow(store, Date.now());
  const back = fleetWakesBack(store, counted.since);
  return {
    feed: store.supervisor.listFeed({ limit: SECTION_FEED_ROWS }),
    supervisors: store.supervisor
      .list()
      .filter((s) => isIssueKey(s.goal) && !store.features.isFeature(s.goal))
      .map((s) => goalLine(store, config, s, counted.since)),
    fleet: fleetLine(store, counted.since),
    features: featureLines(store, config, counted.since),
    modules: moduleLines(store, counted.since),
    placedGoals: placedGoals(store, config),
    budget: {
      maxWakes,
      wakesPerHour,
      fleetWakesPerHour,
      fleetWakesThisHour: back.length,
      fleetWakesBack: back,
      resetAt: counted.resetAt,
      featureWakesPerHour,
      moduleWakesPerHour,
      turnsPerSession,
    },
    timers: store.supervisor.allPendingTimers(SECTION_TIMERS),
  };
}

/** → docs/spec/previews.md#in-the-cockpit */
function goalPreviews(store: Store, goal: number, files: LocalCaptureFiles | undefined): PreviewView[] {
  const world = store.world.getWorldBaseline();
  const goalOf = prGoals(store, world ?? { issues: [] });
  const open = (world?.pullRequests ?? []).filter((pr) => prState(pr) === 'open' && goalOf(pr.number) === goal);
  const decided = store.localQueue.previews.newestForGoal(goal);
  const views: PreviewView[] = decided.map((decision) => {
    const entry = decision.entry === null ? null : store.localQueue.get(decision.entry);
    const run =
      entry === null
        ? null
        : localQueueEntryView(entry, {
            titles: new Map(),
            validationRoot: files?.validationRoot ?? '',
            sign: files?.sign,
          });
    return { pr: decision.pr, decision, run: files === undefined && run !== null ? { ...run, captures: [] } : run };
  });
  for (const pr of open)
    if (!decided.some((d) => d.pr === pr.number)) views.unshift({ pr: pr.number, decision: null, run: null });
  return views;
}

export function supervisorGoal(
  store: Store,
  goal: number,
  signer?: EvidenceCaptureSigner,
  files?: LocalCaptureFiles,
): SupervisorGoalPayload {
  const supervisor = store.supervisor.get(goal);
  return {
    goal,
    line: supervisor === null ? null : supervisorLine(store, supervisor, budgetWindow(store, Date.now()).since),
    picks: store.supervisor.pendingPicks(goal),
    timers: store.supervisor.pendingTimers(goal),
    proofPlan: store.supervisor.newestProofPlan(goal),
    evidence: store.supervisor.listEvidence(goal).map((e) => evidenceView(e, signer)),
    feed: store.supervisor.listFeed({ limit: GOAL_FEED_ROWS, goal }),
    notes: supervisor?.notes ?? '',
    wakes: store.supervisor.listWakes(goal, GOAL_WAKES),
    sessions: goalSessions(store, goal),
    previews: goalPreviews(store, goal, files),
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
