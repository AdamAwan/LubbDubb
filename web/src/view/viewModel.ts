import type {
  AppState,
  Agent,
  SetupPayload,
  TaskSummary,
  AgentFlag,
  EjectionView,
  OrphanedWork,
  Escalation,
  Proposal,
  QueueItem,
  ReadyingAction,
  TicketOrder,
  TicketStateFilter,
  TicketTrackingFilter,
  TicketWatchFilter,
  InsightsWindow,
  GoalAgentsPayload,
} from '../types.js';
import { needsYouOf } from './needsYou.js';
import type { AppliedFix, NeedRow } from './needsYou.js';
import { buildGoalPage } from './goalPage.js';
import { goalOfOrigin } from './goalRefs.js';
import type { GoalPageView, GoalTab } from './goalPage.js';
import { buildPrPage } from './prPage.js';
import type { PrPageView } from './prPage.js';
import type { ConfigTab, ConsolePanel, ConsoleTab, InsightsScope, InsightsView } from '../cockpit/actions.js';
import type {
  ErrorsShow,
  ErrorsSort,
  FeatureDensity,
  FeatureMode,
  FeaturePrFilter,
  FeatureSort,
  OverviewShape,
  Place,
} from '../cockpit/place.js';
import type { OrchView, SupervisorView } from '../cockpit/orchPlace.js';

// → docs/spec/17-cockpit.md

export interface CockpitView {
  state: AppState;
  now: number;
  connected: boolean;
  setup: SetupPayload | null;

  crashed: OrphanedWork[];
  live: Agent[];
  deskRuns: DeskRun[];
  ejected: EjectionView[];
  readying: ReadyingAction[];
  upNext: QueueItem[];
  past: Agent[];
  openEscalations: Escalation[];
  openHumanTaskCount: number;
  liveOverlapCount: number;

  needsYou: NeedRow[];
  selectedGoal: string | null;
  goalPage: GoalPageView | null;
  selectedPr: number | null;
  prPage: PrPageView | null;
  consolePanel: ConsolePanel;
  tab: ConsoleTab;
  collapsedFeatures: ReadonlySet<number>;
  goalTab: GoalTab | null;
  goalOpen: ReadonlySet<string>;
  goalShut: ReadonlySet<string>;
  discussionKind: Place['discussionKind'];
  discussionState: Place['discussionState'];
  configTab: ConfigTab;
  configGroup: string | null;
  ticketWatch: TicketWatchFilter;
  ticketTracking: TicketTrackingFilter;
  ticketState: TicketStateFilter;
  ticketFeature: number | 'none' | null;
  ticketGroup: 'feature' | 'flat';
  ticketOrder: TicketOrder;
  ticketView: 'table' | 'card';
  ticketColumns: string[];
  featureCard: number | null;
  featureSort: FeatureSort;
  featureDensity: FeatureDensity;
  featureClosed: boolean;
  petsBlended: boolean;
  workRow: string | null;
  workLater: boolean;
  errorsBand: string | null;
  errorsSteady: boolean;
  errorsSort: ErrorsSort;
  errorsShow: ErrorsShow;
  errorsText: string | null;
  overviewShape: OverviewShape;
  featureMode: FeatureMode;
  featurePrs: FeaturePrFilter;
  feedGoal: number | null;
  orchView: OrchView;
  orchCycle: string | null;
  orchTrace: string | null;
  supervisorView: SupervisorView;
  supervisorSession: string | null;
  needsAsk: string | null;
  needsFolded: boolean;
  needsOpen: readonly string[];
  needsShut: readonly string[];
  selectedAgent: Agent | null;

  lastPulseAt: number;
  pulseHeld: boolean;

  proposalFor: ReadonlyMap<string, Proposal>;
  agentById: ReadonlyMap<string, Agent>;
  escalationByAgent: ReadonlyMap<string, Escalation>;
  progressByAgent: ReadonlyMap<string, AppState['agentProgress'][number]>;
  limitParked: ReadonlySet<string>;
  stallExpiryByAgent: ReadonlyMap<string, string>;
  flagsByAgent: ReadonlyMap<string, AgentFlag[]>;

  taskFor(agent: Agent): TaskSummary | null;
  agentOnBranch: ReadonlyMap<string, Agent>;
  agentOnGoal: ReadonlyMap<string, Agent>;

  viewingPlan: string | null;
  regroupingPlan: boolean;
  viewingRetro: string | null;
  hatching: string | null;
  viewingScratchpad: string | null;
  insightsView: InsightsView;
  insightsScope: InsightsScope;
  insightsWindow: InsightsWindow;
  poolProject: string | null;
  poolStep: string | null;
  sheetEnvironment: string | null;
}

const LIVE_STATUSES = ['starting', 'running', 'waiting'];

export function runningAgents(agents: readonly Agent[]): number {
  return agents.filter((a) => a.status === 'running').length;
}

export interface DeskRun {
  checkId: string;
  letter: string;
  title: string;
  originRef: string;
  label: string;
  claimedAt: string;
}

function buildDeskRuns(state: AppState): DeskRun[] {
  return (state.validationChecks ?? []).flatMap((check) => {
    if (check.claimedBy === null || check.claimedAt === null) return [];
    return [
      {
        checkId: check.id,
        letter: check.letter,
        title: check.title,
        originRef: check.originRef,
        label: check.claimedBy,
        claimedAt: check.claimedAt,
      },
    ];
  });
}

interface StateInputs {
  state: AppState;
  setup: SetupPayload | null;
  appliedFixes?: readonly AppliedFix[];
  selected: string | null;
  goalAgents?: GoalAgentsPayload | null;
  viewingPlan: string | null;
  regroupingPlan?: boolean;
  viewingRetro: string | null;
  hatching: string | null;
  viewingScratchpad: string | null;
  insightsView: InsightsView;
  insightsScope?: InsightsScope;
  insightsWindow: InsightsWindow;
  poolProject?: string | null;
  poolStep?: string | null;
  sheetEnvironment?: string | null;
  selectedGoal: string | null;
  selectedPr?: number | null;
  consolePanel: ConsolePanel;
  tab: ConsoleTab;
  collapsed?: readonly number[];
  goalTab?: GoalTab | null;
  goalOpen?: readonly string[];
  goalShut?: readonly string[];
  discussionKind?: Place['discussionKind'];
  discussionState?: Place['discussionState'];
  configTab?: ConfigTab;
  configGroup?: string | null;
  ticketWatch?: TicketWatchFilter;
  ticketTracking?: TicketTrackingFilter;
  ticketState?: TicketStateFilter;
  ticketFeature?: number | 'none' | null;
  ticketGroup?: 'feature' | 'flat';
  ticketOrder?: TicketOrder;
  ticketView?: 'table' | 'card';
  ticketColumns?: string[];
  featureCard?: number | null;
  featureSort?: FeatureSort;
  featureDensity?: FeatureDensity;
  featureClosed?: boolean;
  petsBlended?: boolean;
  workRow?: string | null;
  workLater?: boolean;
  errorsBand?: string | null;
  errorsSteady?: boolean;
  errorsSort?: ErrorsSort;
  errorsShow?: ErrorsShow;
  errorsText?: string | null;
  overviewShape?: OverviewShape;
  featureMode?: FeatureMode;
  featurePrs?: FeaturePrFilter;
  feedGoal?: number | null;
  orchView?: OrchView;
  orchCycle?: string | null;
  orchTrace?: string | null;
  supervisorView?: SupervisorView;
  supervisorSession?: string | null;
  needsAsk?: string | null;
  needsFolded?: boolean;
  needsOpen?: readonly string[];
  needsShut?: readonly string[];
}

interface Liveness {
  now: number;
  connected: boolean;
  lastPulseAt: number;
}

interface ViewInputs extends StateInputs, Liveness {}

function groupByAgent<T extends { agentId: string }>(rows: readonly T[] | undefined): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows ?? []) {
    const list = out.get(row.agentId) ?? [];
    list.push(row);
    out.set(row.agentId, list);
  }
  return out;
}

function buildUpNext(state: AppState, live: readonly Agent[]): QueueItem[] {
  const items = state.upcoming?.items ?? [];
  if (items.length === 0) return [];
  const staffed = new Set<string>();
  for (const agent of live) {
    const origin = state.tasks.find((t) => t.id === agent.taskId)?.originRef;
    if (origin) staffed.add(origin);
  }
  for (const action of state.readying ?? []) if (action.originRef) staffed.add(action.originRef);
  return items.filter((item) => !staffed.has(item.origin));
}

/** Everything in the view that the snapshot and the place decide. → docs/spec/17-cockpit.md#the-clock */
export type StateView = Omit<CockpitView, keyof Liveness>;

export function buildViewModel(input: ViewInputs): CockpitView {
  const { now, connected, lastPulseAt } = input;
  return withLiveness(buildStateView(input), { now, connected, lastPulseAt });
}

export function withLiveness(view: StateView, live: Liveness): CockpitView {
  return { ...view, ...live };
}

/** Seconds to the next timer pulse, wrapping past an overdue one. */
export function nextPulseIn(intervalMs: number, lastPulseAt: number, now: number): number {
  const sincePulse = Math.max(0, now - lastPulseAt);
  return Math.max(0, Math.ceil((intervalMs - (sincePulse % intervalMs)) / 1000));
}

export function buildStateView(input: StateInputs): StateView {
  const { state } = input;

  const crashed = state.recovery ?? [];
  const live = state.agents.filter((a) => LIVE_STATUSES.includes(a.status));
  const past = state.agents.filter((a) => !LIVE_STATUSES.includes(a.status));
  const agentById = new Map(state.agents.map((a) => [a.id, a]));
  const openEscalations = state.escalations.filter((e) => e.status === 'open');

  const needsYou = needsYouOf(state.asks ?? [], input.appliedFixes ?? []);
  const goalPage = input.selectedGoal
    ? buildGoalPage(state, input.selectedGoal, needsYou, input.goalAgents ?? null)
    : null;
  const selectedPr = input.selectedPr ?? null;
  const prPage = selectedPr === null ? null : buildPrPage(state, selectedPr);

  return {
    state,
    setup: input.setup,

    crashed,
    live,
    deskRuns: buildDeskRuns(state),
    ejected: (state.ejections ?? []).filter((e) => e.settledAt === null),
    readying: state.readying,
    upNext: buildUpNext(state, live),
    past,
    openEscalations,
    openHumanTaskCount: (state.humanTasks ?? []).filter((t) => t.status === 'open').length,
    liveOverlapCount: (state.overlaps ?? []).filter((o) => o.live).length,

    needsYou,
    selectedGoal: input.selectedGoal,
    goalPage,
    selectedPr,
    prPage,
    ...placeView(input),
    ...ticketsView(input),
    ...featuresView(input),
    ...workView(input),

    selectedAgent: selectedAgentOf(input),

    pulseHeld: crashed.length > 0,

    proposalFor: new Map((state.proposals ?? []).map((p) => [p.escalationId ?? '', p])),
    agentById,
    escalationByAgent: new Map(
      openEscalations.flatMap((e) => (e.agentId ? ([[e.agentId, e]] as [string, Escalation][]) : [])),
    ),
    progressByAgent: new Map(state.agentProgress.map((p) => [p.agentId, p])),
    limitParked: new Set(state.parkedOnLimit),
    stallExpiryByAgent: new Map(state.stallParks.map((p) => [p.agentId, p.expiresAt])),
    flagsByAgent: groupByAgent(state.flags),

    ...agentLookups(input),
    ...modalView(input),
  };
}

function placeView(input: StateInputs) {
  return {
    consolePanel: input.consolePanel,
    tab: input.tab,
    insightsView: input.insightsView,
    insightsScope: input.insightsScope ?? 'mine',
    insightsWindow: input.insightsWindow,
    poolProject: input.poolProject ?? null,
    poolStep: input.poolStep ?? null,
    sheetEnvironment: input.sheetEnvironment ?? null,
    collapsedFeatures: new Set(input.collapsed ?? []),
    goalTab: input.goalTab ?? null,
    goalOpen: new Set(input.goalOpen ?? []),
    goalShut: new Set(input.goalShut ?? []),
    discussionKind: input.discussionKind ?? null,
    discussionState: input.discussionState ?? null,
    configTab: input.configTab ?? 'values',
    configGroup: input.configGroup ?? null,
  } satisfies Partial<CockpitView>;
}

function ticketsView(input: StateInputs) {
  return {
    ticketWatch: input.ticketWatch ?? 'any',
    ticketTracking: input.ticketTracking ?? 'live',
    ticketState: input.ticketState ?? 'any',
    ticketFeature: input.ticketFeature ?? null,
    ticketGroup: input.ticketGroup ?? 'feature',
    ticketOrder: input.ticketOrder ?? 'added',
    ticketView: input.ticketView ?? 'table',
    ticketColumns: input.ticketColumns ?? [],
  } satisfies Partial<CockpitView>;
}

function workView(input: StateInputs) {
  return {
    workRow: input.workRow ?? null,
    workLater: input.workLater ?? false,
    feedGoal: input.feedGoal ?? null,
    orchView: input.orchView ?? 'cycles',
    orchCycle: input.orchCycle ?? null,
    orchTrace: input.orchTrace ?? null,
    supervisorView: input.supervisorView ?? 'wakes',
    supervisorSession: input.supervisorSession ?? null,
    needsAsk: input.needsAsk ?? null,
    needsFolded: input.needsFolded ?? false,
    needsOpen: input.needsOpen ?? [],
    needsShut: input.needsShut ?? [],
  };
}

function featuresView(input: StateInputs) {
  return {
    featureCard: input.featureCard ?? null,
    featureSort: input.featureSort ?? 'wants-you',
    featureDensity: input.featureDensity ?? 'auto',
    featureClosed: input.featureClosed ?? false,
    petsBlended: input.petsBlended ?? false,
    errorsBand: input.errorsBand ?? null,
    errorsSteady: input.errorsSteady ?? false,
    errorsSort: input.errorsSort ?? 'state',
    errorsShow: input.errorsShow ?? 'all',
    errorsText: input.errorsText ?? null,
    overviewShape: input.overviewShape ?? 'cards',
    featureMode: input.featureMode ?? 'board',
    featurePrs: input.featurePrs ?? 'open',
  } satisfies Partial<CockpitView>;
}

function selectedAgentOf(input: StateInputs): CockpitView['selectedAgent'] {
  const { state, selected } = input;
  return (
    state.agents.find((a) => a.id === selected) ??
    (input.goalAgents?.agents ?? []).find((a) => a.id === selected) ??
    null
  );
}

function agentLookups(input: StateInputs) {
  const { state } = input;
  return {
    taskFor: (agent) =>
      state.tasks.find((t) => t.id === agent.taskId) ??
      (input.goalAgents?.tasks ?? []).find((t) => t.id === agent.taskId) ??
      null,
    agentOnBranch: new Map(
      state.agents.flatMap((agent) => {
        if (agent.endedAt !== null) return [];
        const branch = state.tasks.find((t) => t.id === agent.taskId)?.branch ?? null;
        return branch === null ? [] : ([[branch, agent]] as [string, Agent][]);
      }),
    ),
    agentOnGoal: new Map(
      state.agents.flatMap((agent) => {
        if (agent.endedAt !== null) return [];
        const origin = state.tasks.find((t) => t.id === agent.taskId)?.originRef ?? null;
        const goal = goalOfOrigin(state, origin);
        return goal === null ? [] : ([[goal, agent]] as [string, Agent][]);
      }),
    ),
  } satisfies Partial<CockpitView>;
}

function modalView(input: StateInputs) {
  return {
    viewingPlan: input.viewingPlan,
    regroupingPlan: input.regroupingPlan === true,
    viewingRetro: input.viewingRetro,
    hatching: input.hatching,
    viewingScratchpad: input.viewingScratchpad,
  } satisfies Partial<CockpitView>;
}
