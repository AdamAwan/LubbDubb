import type { OrphanedWork } from '../agents/crashRecovery.js';
import type { AskRow } from '../asks/askRow.js';
import type { DispatchRule } from '../dispatcher/rules.js';
import type { FileOverlap } from '../fileOverlap.js';
import type { RunTally } from '../insights/runOutcomes.js';
import type { PlanningPolicy } from '../plans/planning.js';
import type { ControlState } from '../runtimeControl.js';
import type { BuildReading } from '../selfUpdate/upgradePlan.js';
import type { Stack } from '../stacks/stack.js';
import type { IssueSequencing } from '../sequence/readiness.js';
import type {
  AccountRateLimits,
  Agent,
  AgentProgress,
  AgentFlag,
  BugFiling,
  Decision,
  EnvironmentGate,
  EnvironmentGateRelease,
  EnvironmentHealthReading,
  ErrorLogEntry,
  FleetStall,
  Escalation,
  FeatureSequence,
  GoalArrival,
  GoalEnvironmentReach,
  GoalGroupReach,
  GoalLandingReach,
  GoalWatch,
  HumanTask,
  Job,
  JobAttachment,
  JobSchedule,
  ListenerView,
  NoSheet,
  PlanAtom,
  PulseReading,
  PlanCaveatAnswer,
  Proposal,
  ReadyingAction,
  StackLanding,
  StallPark,
  StateQuery,
  TaskSummary,
  ValidationPlanRecord,
  WatchOutcome,
  WatchPlanRecord,
  WatchSourceDeclaration,
  UncardedAmendment,
} from '../types.js';
import type { LocalRunTargetView, LocalRunView } from './localRuns.js';
import type { LocalQueueGlance } from './localQueue.js';
import type { PetState } from './pets.js';
import type { TownGlance } from './town.js';
import type {
  DescriptionFeedback,
  PlanPartView,
  PlanView,
  UndescribedPart,
  UpcomingPlan,
  ValidationCheckView,
  ValidationResourceView,
} from './plans.js';
import type { RemoteSheetView, TenantCommandView } from './remoteValidation.js';
import type { SupervisorSection } from './supervisor.js';
import type { GoalWatchView, WatchAskView } from './watch.js';
import type { CockpitWorld, Issue, PullRequest } from './world.js';

export interface CockpitDecision extends Decision {
  subjectRef: string | null;
}

interface StackLandingView {
  ref: string;
  offer: boolean;
  blockedBy: string | null;
  blockedPr: number | null;
  landing: StackLanding | null;
  landed: number;
}

/**
 * One environment as the cockpit is told about it: its name, what arriving there opens, and
 * whether it is watched. The *declaration*, not a goal's reading of it — `GoalEnvironmentReach`
 * is the reading — because the goal page's obligation tabs are the deployment's shape and must
 * not change between two goals on it.
 * → docs/spec/cockpit.md#the-panes
 */
export interface CockpitEnvironment {
  name: string;
  /** `arrival.opens`, empty where arriving here opens nothing. */
  opens: EnvironmentGate[];
  /** The environment declares a `watch` block, so an arrival here opens a watch window. */
  watched: boolean;
  /** The sources its `watch` answers from, `observe` alone read as one; empty where it declares no watch. */
  watchSources: WatchSourceDeclaration[];
  /** The environment declares a `validate` block, so a goal's work arriving here can be run remotely. */
  validates: boolean;
}

interface CockpitConfig {
  /** Every environment, in promotion order — the order the obligations come due in. */
  environments: CockpitEnvironment[];
  heartbeatIntervalMs: number;
  maxConcurrentAgents: number;
  watchLabel: string;
  profiles: { name: string; description: string }[];
  defaultProfile: string | null;
  desktopFolder: string;
  issueSequencing: IssueSequencing;
  localRunConfigured: boolean;
  localRunStopConfigured: boolean;
  localRunRefreshConfigured: boolean;
  localValidationBrowserConfigured: boolean;
  containerTypes: string[];
  canFileTickets: boolean;
  stateColours: Record<string, string>;
  boardStates: string[];
  canSetWorkItemState: boolean;
  canCloseIssue: boolean;
  /** What the tracker is called on a button that writes to it — `null` where it is neither. */
  trackerName: 'GitHub' | 'ADO' | null;
  canClosePr: boolean;
  canPlaceWorkItem: boolean;
  featureBoard: boolean;
  featureSummaries: boolean;
  /** `discussionsDir` is set, so the goal page draws its Discussion tab. → docs/spec/discussions.md#in-the-cockpit */
  discussions: boolean;
  botPrs: boolean;
  /** Some environment declares an `errors` block, so the Errors tab has something to read. */
  appErrors: boolean;
  /** `outcomesPage` is on, so the Outcomes tab is drawn. → docs/spec/outcomes.md#in-the-cockpit */
  outcomes: boolean;
  areaPaths: string[];
  stateRules: { pickup: string[]; inProgress: string | null; inReview: string | null; returnsTo: string | null } | null;
}

interface CockpitUsage {
  windows: { fiveHourCostUsd: number; sevenDayCostUsd: number };
  rateLimits: AccountRateLimits | null;
  unattributedCostUsd: number;
}

export type StateSection =
  | 'harness'
  | 'control'
  | 'goals'
  | 'plans'
  | 'fleet'
  | 'queue'
  | 'inbox'
  | 'activity'
  | 'asks'
  | 'listener'
  | 'supervisor';

export interface CockpitState {
  config: CockpitConfig;
  control: ControlState;
  worldObservedAt: string | null;
  world: CockpitWorld;
  recovery: OrphanedWork[];
  build: BuildReading;
  /** → docs/spec/pulse.md#when-the-fleet-stops-dispatching */
  fleetStall: FleetStall | null;
  /** What each pulse pass did on the last cycle that reached it. → docs/spec/pulse.md#in-the-cockpit */
  pulse: PulseReading;
  retainedRuns: Issue[];
  archivedPullRequests: PullRequest[];
  plans: PlanView[];
  pets: PetState | null;
  /** Null where the town is off, or not founded yet. → docs/spec/robot-town.md#routes */
  town: TownGlance | null;
  localRun: LocalRunView | null;
  /** The local queue at a glance, for the top bar's chip; null where the queue is off. → docs/spec/local-queue.md#in-the-cockpit */
  localQueue: LocalQueueGlance | null;
  localRunTargets: LocalRunTargetView[];
  /**
   * Every environment that declares a tenant command, whether or not one is running — the top bar's
   * chip is drawn from this. Empty where none does, and then the chip is absent.
   * → docs/spec/remote-validation.md#what-the-gate-shows-while-it-runs
   */
  tenantCommands: TenantCommandView[];
  planParts: PlanPartView[];
  /**
   * Parts whose pull request is open and which nobody has described.
   *
   * It is the server's list rather than the cockpit's subtraction because the
   * described set is not on the wire at all — the goal page reads it per goal, and
   * the rail is drawn over every goal at once.
   * → docs/spec/pull-request-descriptions.md#the-rail-asks-for-it-and-nothing-waits-on-the-answer
   */
  undescribedParts: UndescribedPart[];
  /** Pending amendments to running plans that nobody has been asked about. → docs/spec/needs-you.md#an-amendment-nobody-was-asked-about */
  uncardedAmendments: UncardedAmendment[];
  /** Checked descriptions on open pull requests that found something. */
  descriptionFeedback: DescriptionFeedback[];
  planAtoms: PlanAtom[];
  planCaveatAnswers: PlanCaveatAnswer[];
  validationChecks: ValidationCheckView[];
  /**
   * One record per goal, both halves of it: the plan document's `hint` and the validation planner's
   * `note` and `emptyReason`. It is on the wire because **an empty check set has no check to hang
   * its account on** — the row is where the *how* of a check lives, and a goal that was considered
   * and given no checks draws no row at all, so without this the only surface an operator meets says
   * nothing was planned. → docs/spec/validation.md#saying-nothing-was-worth-running
   */
  validationPlans: ValidationPlanRecord[];
  validationResources: ValidationResourceView[];
  goalWatches: GoalWatch[];
  /**
   * One record per goal whose post-deploy watch the assessor was asked for: its `note`, its
   * `emptyReason`, and whether the operator has accepted it. → docs/spec/post-merge.md#the-operator-accepts-the-set
   */
  watchPlans: WatchPlanRecord[];
  stateQueries: StateQuery[];
  planning: PlanningPolicy;
  stacks: Stack[];
  environmentReach: GoalReachView[];
  environmentHealth: EnvironmentHealthReading[];
  /**
   * The bands the configured environments are read in — one entry per declared `group`, naming
   * its members in the order they are configured. Shipped as the list rather than a field on
   * every row because membership is configuration, not a reading: a group an operator declared
   * and nothing has landed in yet still has to draw, and two surfaces deriving the band from
   * rows they happen to hold is two places for it to disagree.
   * → docs/spec/environments.md#groups
   */
  environmentGroups: EnvironmentGroupView[];
  goalWatchWindows: GoalWatchView[];
  /** The readings only a person can take, still asked for. → docs/spec/post-merge.md#a-source-only-the-operator-can-run */
  watchAsks: WatchAskView[];
  /** Each goal's watch rolled up to one answer. → docs/spec/post-merge.md#the-outcome */
  goalWatchOutcomes: WatchOutcome[];
  featureSequences: FeatureSequence[];
  environmentArrivals: GoalArrival[];
  remoteSheets: RemoteSheetView[];
  stackLandings: StackLandingView[];
  tasks: readonly TaskSummary[];
  jobs: Job[];
  schedules: JobSchedule[];
  agents: Agent[];
  agentProgress: AgentProgress[];
  endedAgents: number;
  readying: ReadyingAction[];
  parkedOnLimit: string[];
  stallParks: StallPark[];
  flags: AgentFlag[];
  artifactUrls: Record<string, string>;
  attachments: JobAttachment[];
  attachmentUrls: Record<string, string>;
  overlaps: FileOverlap[];
  bugFilings: BugFiling[];
  humanTasks: HumanTask[];
  escalations: Escalation[];
  proposals: Proposal[];
  decisions: CockpitDecision[];
  upcoming: UpcomingPlan | null;
  errors: ErrorLogEntry[];
  usage: CockpitUsage;
  runOutcomes: RunTally;
  refUrls: Record<string, string>;
  dispatchRules: Record<string, DispatchRule>;
  /**
   * Every ask on the deployment, in the rail's order, derived on the server so the cockpit and
   * Claude Code read one queue. Its own section, read off whatever else the reply built.
   * → docs/spec/cockpit.md#one-list-for-the-cockpit-and-for-claude-code
   */
  asks: AskRow[];
  /** How many small asks the harness answered itself that the operator has not checked yet. → docs/spec/handled.md */
  handledOpen: number;
  /** Whether a Claude chat is running `/lubbdubb:listen`, and what it was sent. → docs/spec/needs-you.md */
  listener: ListenerView;
  /** Every supervisor's line and the newest feed rows. → docs/spec/feed.md#streaming */
  supervisor: SupervisorSection;
}

/** One declared group of environments, drawn as the one place it stands for. */
interface EnvironmentGroupView {
  name: string;
  environments: string[];
}

export interface GoalReachView {
  goalRef: string;
  environments: GoalEnvironmentReachView[];
  /** The declared groups, rolled up over the rows above. Empty where none is declared. */
  groups: GoalGroupReach[];
  /** Every landing this goal owns, with what each environment said about it. The rows the
   *  counts on `environments` are the AND over — shipped so the cockpit can say which
   *  landing is holding the goal short rather than only how many are. */
  landings: GoalLandingReach[];
  /** The merges counted into the rows' `total` that are no landing yet, by pull request number —
   *  shipped so every one the counts owe has a row of its own. */
  unattributed: number[];
  gateHold: string | null;
  released: EnvironmentGateRelease | null;
}

/**
 * One environment's row on the Environments card. The sheet's line is folded on the **server**, off
 * the same rows the sheet card above it draws — a cockpit that worked it out for itself would be a
 * second opinion drawn beside the reading it describes.
 */
export interface GoalEnvironmentReachView extends GoalEnvironmentReach {
  /** `check plan · 4 checks · 1 blocked`, or null where this goal has no check plan against this environment. */
  sheet: string | null;
  /** Why a validating environment holds no sheet for this goal; null where it has one or cannot run one. */
  noSheet: NoSheet | null;
}
