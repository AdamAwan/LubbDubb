import type {
  PrPerson,
  TenantCommandOutput,
  GoalWatchDeclaration,
  FaultReports,
  RecoveryVerdict,
  UpgradeAction,
  SnoozeTarget,
  WorkNodeView,
  CaveatAnswerInput,
  CheckDecline,
  InvestigationResolution,
  ListenItem,
} from '../types.js';
import type { FeatureMode, InsightsKind, InsightsQuestion, InsightsScope, Place, WatchFilter } from './place.js';
import type { OrchView, SourceView, SupervisorView } from './orchPlace.js';
import type { GoalTab } from '../view/goalPage.js';

// → docs/spec/cockpit.md#the-address-bar

type ValidationAct =
  | { kind: 'result'; result: 'passed' | 'failed'; note: string }
  | { kind: 'defer'; reason: string }
  | { kind: 'waive'; reason: string }
  | { kind: 'reset' }
  | { kind: 'handover'; to: 'fleet' | 'human' };

export type ConfigTab = 'values' | 'raw' | 'ci' | 'prompts' | 'mcp' | 'notifications' | 'theme';

export type ConsolePanel =
  | 'faults'
  | 'launch'
  | 'build'
  | 'localRun'
  | 'tenants'
  | 'setup'
  | 'record'
  | 'roadmap'
  | 'environments'
  | { ask: string }
  | null;

export type ConsoleTab =
  | 'home'
  | 'needs'
  | 'prs'
  | 'tickets'
  | 'features'
  | 'bots'
  | 'handled'
  | 'inbox'
  | 'errors'
  | 'insights'
  | 'outcomes'
  | 'watch'
  | 'local'
  | 'pets'
  | 'town'
  | 'config'
  | 'feed';

export interface CockpitActions {
  refresh(): Promise<void>;
  pulse(): Promise<void>;
  clearErrors(): Promise<void>;
  resetWakeBudget(): Promise<void>;

  select(agentId: string | null): void;

  killAgent(agentId: string): Promise<void>;
  /** Accept or decline the story order proposed on a Feature. */
  answerFeatureOrder(featureNumber: number, answer: 'accepted' | 'declined', by: string): Promise<void>;
  completeAgent(agentId: string): Promise<void>;
  interruptAgent(agentId: string): Promise<void>;
  liftAgentProfile(agentId: string, profile: string): Promise<void>;
  respondAgent(agentId: string, text: string): Promise<void>;
  resumeAgent(agentId: string): Promise<void>;
  extendStall(agentId: string): Promise<void>;

  answerEscalation(id: string, text: string): Promise<void>;
  answerQuestions(id: string, answers: (string | null)[]): Promise<void>;
  dismissEscalation(id: string, note?: string): Promise<void>;
  decideProposal(
    id: string,
    verdict: 'accept' | 'reject',
    note?: string,
    acknowledged?: string[],
    answers?: CaveatAnswerInput[],
    declined?: CheckDecline[],
  ): Promise<void>;
  backOutProposal(id: string, verdict: 'close' | 'hold', note?: string): Promise<void>;
  overruleShortfall(issueNumber: number, proposalId: string, text: string): Promise<void>;
  releaseEnvironmentGate(issueNumber: number, released: boolean, note?: string): Promise<void>;
  decidePermission(id: string, allow: boolean, note?: string): Promise<void>;
  decideRecovery(taskId: string, verdict: RecoveryVerdict): Promise<void>;

  replan(planId: string, fresh?: boolean): Promise<void>;
  acceptWatch(issueNumber: number): Promise<void>;
  sendBackWatch(issueNumber: number, words: string): Promise<void>;
  saveWatchCheck(issueNumber: number, check: GoalWatchDeclaration): Promise<string[]>;
  deleteWatchCheck(issueNumber: number, checkId: string): Promise<void>;
  extendWatch(issueNumber: number, environment: string): Promise<void>;
  /** A person's answer to a reading only they can take. → docs/spec/post-merge.md#a-source-only-the-operator-can-run */
  answerWatchAsk(id: string, answer: string, presence: string | null): Promise<void>;
  /** Writes the watch's outcome to the goal's discussion file; the link that calls it opens `/lubbdubb:discuss <n>` itself. */
  discussWatchOutcome(issueNumber: number): Promise<void>;
  setValidation(issueNumber: number, checkId: string, act: ValidationAct): Promise<void>;
  /** Mark these checks passed in one write. → docs/spec/validation.md#marking-them-all-passed */
  passValidation(issueNumber: number, checkIds: string[]): Promise<void>;
  viewPlan(planId: string | null): void;
  regroupPlanView(on: boolean): void;
  viewRetro(issueRef: string | null): void;
  hatchEgg(id: string | null): void;
  viewScratchpad(issueRef: string | null): void;
  openConfig(where: { configTab?: ConfigTab; configGroup?: string | null }): void;
  /** Insights' landing: no question drilled into, no kind open. */
  openInsights(): void;
  /** One of Insights' four questions, or the landing for null — a place, never a useState. */
  openInsightsQuestion(question: InsightsQuestion | null): void;
  /** One kind of work's page on Insights, or the landing for null. */
  openInsightsKind(kind: InsightsKind | null): void;
  selectGoal(ref: string | null): void;
  /**
   * The goal, opened on the pane the ask being pressed is answered in. `selectGoal`
   * alone drops the pane and leaves
   * the landing to the lifecycle rule, which sends a goal whose checks have begun to
   * Validate however the press was about its plan — an ask that opens a pane it is not
   * drawn in, with nothing red. → docs/spec/cockpit.md#which-pane-opens
   */
  openGoalPane(ref: string, pane: GoalTab): void;
  selectPr(prNumber: number | null): void;
  reopenThread(prNumber: number, threadId: string, reopened: boolean): Promise<void>;
  assignPr(prNumber: number, personId: string, name?: string): Promise<void>;
  searchAssignees(query: string): Promise<PrPerson[]>;
  declineAssignPr(prNumber: number): Promise<void>;
  closeBotPr(prNumber: number): Promise<void>;
  unclaimBotPr(prNumber: number): Promise<void>;
  openPanel(panel: ConsolePanel): void;
  applyConfigFix(checkId: string, set: Record<string, unknown>): Promise<void>;
  undoConfigFix(checkId: string): Promise<void>;
  dismissConfigFix(checkId: string): void;
  upgrade(action: UpgradeAction, opts?: { interrupt?: boolean }): Promise<void>;
  checkBuild(): Promise<void>;
  pullProject(): Promise<void>;
  snoozeUpdate(target: SnoozeTarget): Promise<void>;
  startLocalRun(issueNumber: number, ref?: string): Promise<void>;
  stopLocalRun(): Promise<void>;
  messageLocalRun(text: string): Promise<void>;
  refreshLocalRun(): Promise<void>;
  localRunOutput(): Promise<string[]>;
  tenantCommandOutput(environment: string): Promise<TenantCommandOutput>;
  validateLocally(issueNumber: number, opts?: { swap?: boolean; refresh?: boolean }): Promise<void>;
  cancelLocalValidation(issueNumber: number): Promise<void>;
  openTab(tab: ConsoleTab): void;
  /** The Features tab, opened on one Feature's card. */
  openFeature(issueNumber: number): void;
  setTicketQuery(
    next: Partial<
      Pick<
        Place,
        | 'ticketWatch'
        | 'ticketTracking'
        | 'ticketState'
        | 'ticketFeature'
        | 'ticketGroup'
        | 'ticketOrder'
        | 'ticketView'
        | 'ticketColumns'
      >
    >,
  ): void;
  setFeatureQuery(
    next: Partial<Pick<Place, 'featureCard' | 'featureSort' | 'featureDensity' | 'featureClosed' | 'featurePrs'>>,
  ): void;
  /** Which shape the overview draws in — a place, never a useState. */
  /** Board or one Feature at a time — a place, never a useState. */
  setFeatureMode(mode: FeatureMode): void;
  setWatchFilter(filter: WatchFilter): void;
  /** Insights for this fleet or the pool — a place, never a useState. */
  setInsightsScope(scope: InsightsScope): void;
  /** Which outcome the Outcomes tab draws — a place, never a useState. */
  pickOutcome(id: string | null): void;
  collapseFeature(issueNumber: number, collapsed: boolean): void;
  openGoalSection(section: string, open: boolean): void;
  /** Which pane of the goal page is open — a place, never a useState. Null hands it back to the lifecycle rule. */
  openGoalTab(tab: GoalTab | null): void;
  /** Which kind and state of entry the Discussion tab draws — a place, never a useState. */
  filterDiscussion(next: Partial<Pick<Place, 'discussionKind' | 'discussionState'>>): void;
  /** Which environment's validation sheet the goal page is showing — a place, never a useState. */
  openRemoteSheet(environment: string | null): void;
  ruleRemoteQuery(issueNumber: number, environment: string, rowId: string, accept: boolean): Promise<void>;
  selectRemoteRow(issueNumber: number, environment: string, rowId: string, selected: boolean): Promise<void>;
  setUpRemoteSheet(issueNumber: number, environment: string): Promise<void>;
  cancelRemoteRun(issueNumber: number, environment: string): Promise<void>;
  giveRemoteOk(issueNumber: number, environment: string): Promise<void>;
  withdrawRemoteOk(issueNumber: number, environment: string): Promise<void>;
  markRemoteNotHere(issueNumber: number, environment: string, note: string): Promise<void>;
  reseedRemoteTenant(issueNumber: number, environment: string): Promise<void>;
  reorderUpNext(origins: string[]): Promise<void>;
  setUpNextProfile(origin: string, profile: string | null): Promise<void>;

  openPet(id: string): Promise<void>;
  feedPet(id: string, beats: number): Promise<void>;
  renamePet(id: string, name: string): Promise<void>;
  placePet(id: string, placed: boolean): Promise<void>;
  blendPet(id: string): Promise<void>;
  showBlendedPets(show: boolean): void;
  /** The Orchestrator tab on one supervisor, by its key, or on all of them — a place, never a useState. */
  filterFeed(goal: number | null): void;
  /** The Orchestrator tab on all supervisors and one of its views — a place, never a useState. */
  openOrchestrator(view: OrchView): void;
  /** The Sources tab on one of its views — a place, never a useState. */
  openSources(view: SourceView): void;
  /** The Orchestrator tab with one cycle's decisions open. */
  openCycle(cycleId: string): void;
  /** The Orchestrator tab's Trace view, following `of` (`task:<id>`, `decision:<id>`, `pick:<id>`) back. */
  openTrace(of: string): void;
  /** A goal's page on its Supervisor tab, on one of that tab's views. */
  openSupervisor(goal: number, view: SupervisorView): void;
  /** The goal page's Supervisor tab, switched to another of its views, and to a saved session's transcript. */
  setSupervisorView(view: SupervisorView, session?: string | null): void;
  /** Needs you's ask in front, its fold and the line's opened and folded goals — a place, never a useState. */
  setNeeds(next: Partial<Pick<Place, 'needsAsk' | 'needsFolded' | 'needsOpen' | 'needsShut'>>): void;
  /** The island Robot Town is looking at, and what is open over it — a place, never a useState. */
  setTown(next: Partial<Pick<Place, 'townIsland' | 'townOpen'>>): void;
  /** The search box, holding this text, or null to shut it. → docs/spec/search.md#the-box */
  openSearch(text: string | null): void;
  /** Needs you, with this ask in front and open. */
  openAsk(id: string): void;
  /** The PRs tab with this pull request open in its modal, or the modal closed. */
  openPrStop(prNumber: number | null): void;
  /** The Errors tab, on a band, with steady and gone drawn or folded, ordered and narrowed — a place, never a useState. */
  openErrors(
    where: Partial<Pick<Place, 'errorsBand' | 'errorsSteady' | 'errorsSort' | 'errorsShow' | 'errorsText'>>,
  ): void;

  completeHumanTask(id: string, note?: string): Promise<void>;
  declineHumanTask(id: string, note: string): Promise<void>;
  closeHumanTaskTicket(id: string, note?: string): Promise<void>;
  dismissHumanTask(id: string): Promise<void>;

  setPrWatched(prNumber: number, watched: boolean): Promise<void>;
  setStackLanding(ref: string, landing: boolean): Promise<void>;
  setIssueWatched(issueNumber: number, watched: boolean): Promise<void>;
  setIssueState(issueNumber: number, state: string): Promise<void>;
  setGoalPriority(issueNumber: number, priority: boolean): Promise<void>;
  /** Pushes one part or pull request through every cap, or drops the push. → docs/spec/dispatch.md#pushing-one-item-through */
  setPush(origin: string, pushed: boolean): Promise<void>;
  /** Snoozes a goal until `until`, or until woken where null; `snoozed` false wakes it. → docs/spec/snooze.md */
  snoozeGoal(issueNumber: number, snoozed: boolean, until: string | null): Promise<void>;
  liftCooldown(issueNumber: number, origins: string[]): Promise<void>;
  setIssueProfile(issueNumber: number, profile: string | null): Promise<void>;
  setIssueParent(issueNumber: number, parent: number | null): Promise<void>;
  setIssueAreaPath(issueNumber: number, areaPath: string | null): Promise<void>;
  setPartProfile(planId: string, slug: string, profile: string | null): Promise<void>;
  restartPart(planId: string, slug: string): Promise<void>;
  regroupPlan(
    planId: string,
    groups: { slug: string; atoms: string[]; title?: string; scope?: string }[],
  ): Promise<void>;
  setIssueConclusion(issueNumber: number, verdict: 'done' | 'more_work' | null): Promise<void>;
  setIssueAppraisal(issueNumber: number, verdict: 'workable' | 'unclear' | null): Promise<void>;

  /** Settle the investigation's findings, or — null — throw them away so the issue is investigated again. */
  resolveInvestigation(issueNumber: number, resolution: InvestigationResolution | null): Promise<void>;

  addInstruction(issueNumber: number, text: string): Promise<void>;

  withdrawInstruction(issueNumber: number, id: string): Promise<void>;

  raiseBug(issueNumber: number, summary: string, title?: string): Promise<void>;

  loadFaultReports(): Promise<FaultReports>;

  dismissRun(issueNumber: number, note?: string): Promise<void>;

  fetchWorkSubtree(ref: string): Promise<{ nodes: WorkNodeView[] }>;

  /** Called from the Needs you page and nowhere else. → docs/spec/needs-you.md#scope */
  listenSend(item: ListenItem, again?: boolean): Promise<void>;
}
