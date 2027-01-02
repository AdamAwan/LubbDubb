import { prRefStyle } from '../pr/prRef.js';
import { configFilePath, projectConfigFilePath, type Config } from '../config/config.js';
import { Store } from '../store/store.js';
import { CompositeConnector } from '../integrations/compositeConnector.js';
import { PoolDesk } from '../pool/poolDesk.js';
import type { TicketFiler } from '../tickets/filing.js';
import type { UpstreamIssues } from '../tickets/upstream.js';
import type { Worktrees } from '../worktree/worktreeManager.js';
import { PrewarmDesk } from '../worktree/prewarmDesk.js';
import { discussionIntake, fleetDiscussions } from '../discussions/subject.js';
import { AreaPathDirectory } from '../intake/areaPaths.js';
import type { AreaPathTree } from '../intake/placement.js';
import { TicketSweep } from '../tickets/sweep.js';
import { WorkGraphRecorder } from '../graph/workGraphRecorder.js';
import { AgentManager } from '../agents/agentManager.js';
import { FileEventsSpool } from '../agents/fileEvents.js';
import { AttachmentFiles } from '../jobs/attachmentFiles.js';
import { EscalationInbox } from '../escalation/escalationInbox.js';
import { ProposalDesk } from '../proposals/proposalDesk.js';
import { StackLandingDesk } from '../stacks/landingDesk.js';
import { agentCard } from '../escalation/context.js';
import { wireBlocks } from '../escalation/blocked.js';
import { defaultConfigDir, defaultSocketPath, McpBridgeServer } from '../mcp/server.js';
import type { McpDesktopServer } from '../mcp/desktop.js';
import { buildDesktop } from './systemDesktop.js';
import { ValidationReadyDesk } from '../validation/readyDesk.js';
import type { WatchDryRunner } from '../environments/watchDryRun.js';
import type { WatchAsks } from '../environments/watchAsks.js';
import { StateQueryDesk } from '../validation/remote/stateQueries.js';
import { RemoteValidationDesk } from '../validation/remote/desk.js';
import type { AppErrorTrackerDesk } from '../appErrors/tracker.js';
import { RemoteRunDesk } from '../validation/remote/run.js';
import { RemoteReadingDesk } from '../validation/remote/readings.js';
import { RemoteListingDesk } from '../validation/remote/listing.js';
import { stepCapabilities } from '../validation/steps.js';
import { UpdateDesk } from '../selfUpdate/updateDesk.js';
import type { McpToolDeps } from '../mcp/tools/context.js';
import { applyInvestigateLabel, issueWatchContext } from '../issueWatch.js';
import { appraisalHandler } from '../handled/handled.js';
import type { SupervisorDeps } from '../supervisor/deps.js';
import { takeAsk, takeBlock, withdrawAgentQuestion } from '../supervisor/guidance/workerQuestions.js';
import { PermissionDesk } from '../agents/permissionDesk.js';
import { RecoveryDesk } from '../agents/recoveryDesk.js';
import { ActionExecutor } from '../executor/actionExecutor.js';
import { ReadyingBoard } from '../executor/readying.js';
import { loadPromptTemplates, type PromptTemplates } from '../dispatcher/promptTemplates.js';
import { loadReviewCharters } from '../review/charter.js';
import { reviewModeNames } from '../review/prReview.js';
import type { Dispatcher } from '../dispatcher/dispatcher.js';
import type { IssuePickupPolicy } from '../dispatcher/issuePickup.js';
import { orderedProfiles } from '../agents/modelPolicy.js';
import { Harness, cycleRan } from '../harness.js';
import { FleetStallWatch } from '../fleetStall.js';
import { CycleTrigger } from '../cycleTrigger.js';
import { RuntimeControl } from '../runtimeControl.js';
import { PetKeeper } from '../pets/keeper.js';
import type { TownKeeper } from '../town/keeper.js';
import { LocalRunner } from '../localRun/runner.js';
import { LocalValidationDesk } from '../validation/local/desk.js';
import type { LocalValidationAutoPress } from '../validation/local/auto.js';
import { LocalRunWatch } from '../localRun/watch.js';
import { LiveConfig } from '../config/configApply.js';
import { ErrorLog } from '../errorLog.js';
import { lateReads } from '../server/askReads.js';
import { buildListener, type Listener, wireAutoSend } from './systemListen.js';
import type { SetupReading } from '../setup/reading.js';
import {
  type BuildOptions,
  type LateBinding,
  type Foundation,
  buildFoundation,
  lateBinding,
  lateParts,
  buildAgentRuntime,
  buildPluginDesk,
  foundationParts,
} from './systemFoundation.js';
import { type Fleet, buildAgentManager, buildFleet } from './systemFleet.js';
import { harnessReads } from './systemHarnessReads.js';
import { buildLocalRuns } from './systemLocalRuns.js';
import { type LocalQueueDesk, localQueueHarnessDeps, wireLocalQueue } from './systemLocalQueue.js';
import { buildSupervisor, type SupervisorParts, supervisorPulseDesks, wireSupervisor } from './systemSupervisor.js';
import { wireTown } from './systemTown.js';
import type { PrioritiesDesk } from '../priorities/prioritiesDesk.js';
import type { StandupDesk } from '../standup/standupDesk.js';
import type { SignalsDesk } from '../signals/signalsDesk.js';
import type { OutcomesDesk } from '../outcomes/desk.js';
import { fleetTurns } from './systemTurns.js';
import type { InboxFiles } from '../inbox/inboxFiles.js';
import type { InboxSortDesk } from '../inbox/sortDesk.js';
import type { TeamsScanDesk } from '../inbox/teams.js';
import { buildInbox } from './systemInbox.js';
import type { buildExtensionHost } from '../extensions/host.js';
import { watchHintRequired } from '../plans/planning.js';
import {
  type IntakeDesks,
  buildIntakeDesks,
  type EnvironmentDesks,
  buildEnvironmentDesks,
  environmentParts,
  type LessonDesks,
  buildLessonDesks,
  type BenchDesks,
  buildBenchDesks,
} from './systemDesks.js';

// → docs/spec/overview.md

export interface System {
  config: Config;
  /** The last reading `/api/setup` took — the ask queue's config rows, for the cockpit and for `ask_next`. */
  setupReading: { latest: SetupReading | null };
  store: Store;
  connector: CompositeConnector;
  /** What the harness writes through: the connector, or the sink a test injected in its place. */
  sink: Foundation['sink'];
  agents: AgentManager;
  escalations: EscalationInbox;
  proposals: ProposalDesk;
  landings: StackLandingDesk;
  permissions: PermissionDesk;
  areaPaths: AreaPathDirectory;
  recovery: RecoveryDesk;
  executor: ActionExecutor;
  readying: ReadyingBoard;
  dispatcher: Dispatcher;
  harness: Harness;
  localCycles: CycleTrigger;
  graph: WorkGraphRecorder;
  tickets: TicketSweep;
  pool?: PoolDesk;
  watch: WatchDryRunner;
  /** The readings only a person can take. → docs/spec/post-merge.md#a-source-only-the-operator-can-run */
  watchAsks: WatchAsks;
  stateQueries: StateQueryDesk;
  remoteValidation: RemoteValidationDesk;
  appErrorTracker: AppErrorTrackerDesk;
  appErrorTriage: EnvironmentDesks['appErrorTriage'];
  /** Settles repo-lesson drafts and opens the next. → docs/spec/repo-lessons.md#the-record-and-the-desk */
  lessons: LessonDesks['lessons'];
  /** What `lesson_conclude` does. → docs/spec/repo-lessons.md#the-outcome */
  lessonOutcomes: LessonDesks['lessonOutcomes'];
  /** The review areas and lesson label every did-it-work reading is made with. → docs/spec/repo-lessons.md#did-it-work */
  lessonReading: LessonDesks['lessonReading'];
  /** Every fleet's lesson pull requests, read in the background. → docs/spec/repo-lessons.md#across-fleets */
  lessonPrs: LessonDesks['lessonPrs'];
  /** `lessons.parentWorkItem`, read once at boot and before a lesson's Task is filed. → docs/spec/repo-lessons.md#the-lessons-own-work-item */
  lessonParent: LessonDesks['lessonParent'];
  validationReady: ValidationReadyDesk;
  remoteRuns: RemoteRunDesk;
  remoteIntents: EnvironmentDesks['remoteIntents'];
  remoteReadings: RemoteReadingDesk;
  remoteListings: RemoteListingDesk;
  appErrorPayloads: EnvironmentDesks['appErrorPayloads'];
  prAssign: IntakeDesks['prAssign'];
  botPrs: BenchDesks['botPrs'];
  botPrRisks: BenchDesks['botPrRisks'];
  filing: TicketFiler;
  upstream: UpstreamIssues;
  updates: UpdateDesk;
  /** The project clone's pack store, read and repacked by the pulse; absent when a test fakes git. */
  cloneUpkeep?: Foundation['cloneUpkeep'];
  /** Ages old transcripts, decisions and task prompts out. → docs/spec/store.md#history-retention */
  retention: Foundation['retention'];
  /** What each pulse pass did when a cycle last reached it. → docs/spec/pulse.md */
  pulseLedger: Foundation['pulseLedger'];
  runtimeControl: RuntimeControl;
  pets: PetKeeper;
  town: TownKeeper;
  /** Work above the cut-line, room under the cap, and nothing started. → docs/spec/pulse.md#when-the-fleet-stops-dispatching */
  fleetStall: FleetStallWatch;
  localRun: LocalRunner;
  localValidations: LocalValidationDesk;
  localValidationAuto: LocalValidationAutoPress;
  localRunWatch: LocalRunWatch;
  localQueue: LocalQueueDesk;
  liveConfig: LiveConfig;
  issuePickup: IssuePickupPolicy;
  prompts: PromptTemplates;
  fileEvents: FileEventsSpool;
  attachments: AttachmentFiles;
  mcp: McpBridgeServer;
  desktop: McpDesktopServer;
  /** Whether a Claude chat is running the listen loop, and what the Needs you page sent it. → docs/spec/needs-you.md#the-wait */
  listener: Listener;
  plugin: ReturnType<typeof buildPluginDesk>;
  /** The project's extensions and the slots they fill. → docs/spec/extensions.md */
  extensions: ReturnType<typeof buildExtensionHost>;
  worktrees: Worktrees;
  /** The one object every discussion read and write goes through. → docs/spec/discussions.md */
  discussions: Foundation['discussions'];
  /** Pulls a discussion file's new tracker comments in. → docs/spec/discussions.md#pulling-tracker-comments-in */
  discussionPulls: Foundation['discussionPulls'];
  errors: ErrorLog;
  /** Event-loop lag and slow store reads; started and stopped by `main`. → docs/spec/observability.md#the-runtime-watch */
  runtimeHealth: Foundation['runtimeHealth'];
  configFile: string;
  projectConfigFile: string;
  /** The supervisor's feed, its event queue and the bag every supervisor tool receives. → docs/spec/supervisor.md */
  supervisor: SupervisorParts;
  /** Orders the work waiting for a slot; null where no ranking turn may launch. → docs/spec/priorities.md */
  priorities: PrioritiesDesk | null;
  /** Writes the daily standup update; null where no standup turn may launch. → docs/spec/standup.md */
  standup: StandupDesk | null;
  /** Keeps the project signals' summaries current; null where no signals turn may launch. → docs/spec/signals.md */
  signals: SignalsDesk | null;
  /** Reads the project's research vault for the Outcomes tab. → docs/spec/outcomes.md */
  outcomes: OutcomesDesk;
  /** The inbox's drops and Later file. → docs/spec/inbox.md */
  inbox: InboxFiles;
  /** Sorts new drops; null where no sorting turn may launch or the inbox is off. */
  inboxSorter: InboxSortDesk | null;
  inboxMatcher: ReturnType<typeof buildInbox>['inboxMatcher'];
  /** Reads the Teams chats for the inbox; `off` says why a configured one cannot run; null where none is. → docs/spec/inbox.md#teams */
  teams: TeamsScanDesk | { off: string } | null;
}

export function buildSystem(config: Config, opts: BuildOptions = {}): System {
  const late = lateBinding();
  const base = buildFoundation(config, opts);
  const runtime = buildAgentRuntime(config, opts, base);
  const listener = buildListener(base.store, opts.listenClock);
  const channels = buildChannels(config, base, late, listener);
  const crew = buildAgentManager(config, base, runtime, channels, late);
  const fleet = buildFleet(config, opts, base, channels, crew, late);
  const intake = buildIntakeDesks(config, opts, base, channels);
  const envs = buildEnvironmentDesks(config, opts, base, fleet.proposals);
  const lessons = buildLessonDesks(config, base);
  const bench = {
    ...buildBenchDesks(config, opts, base, channels, fleet),
    graph: new WorkGraphRecorder({ store: base.store, errors: base.errors }),
  };
  const supervisor = buildSupervisor(config, opts, base, { fleet, listener, channels, runtime, envs, bench });
  const harness = buildHarness(config, opts, { base, channels, fleet, intake, envs, lessons, bench, late, supervisor });
  const pulse = wirePulse(config, base, fleet, harness, supervisor.deps);
  wireSupervisor(supervisor, base, { pulse, harness, agents: fleet.agents, fleet });
  const local = buildLocalRuns(config, opts, base, runtime, { pulse, bench, channels });
  const localQueue = wireLocalQueue(config, opts, base, { fleet, local, supervisor, pulse });
  const system: System = {
    config,
    setupReading: { latest: null },
    store: base.store,
    connector: base.connector,
    sink: base.sink,
    agents: fleet.agents,
    escalations: fleet.escalations,
    proposals: fleet.proposals,
    landings: fleet.landings,
    permissions: fleet.permissions,
    areaPaths: base.areaPaths,
    recovery: fleet.recovery,
    executor: fleet.executor,
    readying: fleet.readying,
    dispatcher: fleet.dispatcher,
    harness,
    ...pulse,
    graph: bench.graph,
    tickets: bench.tickets,
    pool: bench.pool,
    filing: bench.filing,
    upstream: bench.upstream,
    ...environmentParts(envs),
    ...lessons,
    validationReady: bench.validationReady,
    prAssign: intake.prAssign,
    botPrs: bench.botPrs,
    botPrRisks: bench.botPrRisks,
    updates: bench.updates,
    runtimeControl: base.runtimeControl,
    localRun: local.localRun,
    localRunWatch: local.localRunWatch,
    localQueue,
    localValidations: local.localValidations,
    localValidationAuto: local.localValidationAuto,
    liveConfig: fleet.liveConfig,
    configFile: opts.configFile ?? configFilePath(),
    projectConfigFile: opts.projectConfigFile ?? projectConfigFilePath(config.repoRoot),
    issuePickup: fleet.issuePickup,
    prompts: channels.prompts,
    fileEvents: runtime.fileEvents,
    attachments: runtime.attachments,
    mcp: channels.mcp,
    desktop: channels.desktop,
    listener,
    plugin: buildPluginDesk(config, opts, base.errors),
    extensions: base.extensions,
    ...foundationParts(base),
    errors: base.errors,
    runtimeHealth: base.runtimeHealth,
    supervisor,
    ...fleetTurns(config, opts, base, { supervisor, harness, pulse, channels, runtime, late }),
    ...buildInbox(config, opts, base, { harness, channels, runtime }),
  };
  late.bind(lateParts({ fleet, envs, lessons, bench, harness, local, intake, system, reads: lateReads(system) }));
  wireAutoSend(system);
  return system;
}

interface HarnessPhases {
  base: Foundation;
  channels: Channels;
  fleet: Fleet;
  intake: IntakeDesks;
  envs: EnvironmentDesks;
  lessons: LessonDesks;
  bench: BenchDesks & { graph: WorkGraphRecorder };
  late: LateBinding;
  supervisor: SupervisorParts;
}

export type Channels = ReturnType<typeof buildChannels>;

function buildChannels(config: Config, base: Foundation, late: LateBinding, listener: Listener) {
  const { store, errors, sink, areaPaths, watchLabel } = base;
  const mcp: McpBridgeServer = new McpBridgeServer({
    store,
    agents: (): AgentManager => late.get().agents,
    argsRetentionDays: config.mcpArgsRetentionDays,
    configDir: defaultConfigDir(),
    socketPath: defaultSocketPath(),
    profiles: orderedProfiles(config.agentModels),
    reviewModes: reviewModeNames(config.review),
    reviewAllowSkip: config.review.allowSkip,
    projectLabels: config.insights.labels,
    reviewPublisher: base.reviewPublisher,
    checkSets: config.validation.checkSets,
    autoUseAgentDescriptions: config.autoUseAgentDescriptions,
    prAnswerBounds: config.prAnswers,
    repoRoot: config.repoRoot,
    areaPaths: (): AreaPathTree | null => areaPaths.current(),
    permissions: (): PermissionDesk => late.get().permissions,
    openPr: (): McpToolDeps['openPr'] => ({
      sink,
      defaultBranch: config.defaultBranch,
      prompts,
      watchLabel,
      prRefStyle: prRefStyle(config.integrations.sourceControl),
    }),
    filing: (): McpToolDeps['filing'] => late.get().filing,
    prReply: (): McpToolDeps['prReply'] => late.get().executor,
    watch: (): McpToolDeps['watch'] => late.get().watchDryRun,
    watchHintRequired: watchHintRequired(config.environments),
    watchEnvironments: config.environments,
    state: (): McpToolDeps['state'] => late.get().stateQueries,
    localValidations: (): LocalValidationDesk => late.get().localValidations,
    remoteReadings: (): RemoteReadingDesk => late.get().remoteReadings,
    remoteListings: (): RemoteListingDesk => late.get().remoteListings,
    localRun: (): { runner: LocalRunner; watch: LocalRunWatch } => ({
      runner: late.get().localRun,
      watch: late.get().localRunWatch,
    }),
    localQueue: (): LocalQueueDesk => late.get().localQueue,
    investigateLabel: (issueNumber: number): Promise<void> =>
      applyInvestigateLabel(
        issueWatchContext({ store, connector: sink, errors, config }),
        store.investigations,
        issueNumber,
        'after the goal appraisal asked for an investigation',
      ),
    handleAppraisal: appraisalHandler(config, base),
    stepCapabilities: (): McpToolDeps['stepCapabilities'] => stepCapabilities(config.environments),
    discussions: fleetDiscussions(base.discussions, store, config.issueContainerTypes),
    lessons: () => late.get().lessonOutcomes,
    postMerge: () => late.get().postMerge,
    errors,
  });

  const prompts = loadPromptTemplates(config.promptTemplatesDir);

  const reviewCharters = loadReviewCharters(config.repoRoot, config.review, (error, path) =>
    errors.record({
      source: 'boot',
      message: `Review charter "${path}" could not be read; the reviewer runs without it.`,
      detail: error instanceof Error ? error.message : String(error),
    }),
  );

  const desktop = buildDesktop(config, base, prompts, late, listener);
  return { mcp, prompts, reviewCharters, desktop };
}

function buildHarness(
  config: Config,
  opts: BuildOptions,
  { base, fleet, intake, envs, lessons, bench, late, supervisor }: HarnessPhases,
): Harness {
  const { store, connector, areaPaths, errors, runtimeControl, watchLabel } = base;
  const reads = harnessReads(config, store, fleet.featureBoard, opts.browserBundle);
  return new Harness({
    store,
    connector,
    dispatcher: fleet.dispatcher,
    executor: fleet.executor,
    featureStandings: reads.featureStandings,
    ...intake,
    areaPaths,
    closeOuts: bench.closeOuts,
    unwatchedChildren: bench.unwatchedChildren,
    validationAsks: bench.validationAsks,
    validationReady: bench.validationReady,
    burn: bench.burn,
    autonomy: supervisor.deps.autonomy,
    cloneUpkeep: base.cloneUpkeep,
    retention: base.retention,
    recordingRetention: base.recordingRetention,
    v1BackupRetention: base.v1BackupRetention,
    runway: bench.runway,
    issuePickup: fleet.issuePickup,
    environments: envs.environments,
    watched: watchHintRequired(config.environments),
    appErrors: envs.appErrors,
    appErrorTracker: envs.appErrorTracker,
    appErrorTriage: envs.appErrorTriage,
    lessons: lessons.lessons,
    remoteValidation: envs.remoteValidation,
    remoteIntents: envs.remoteIntents,
    review: config.review,
    reviewProber: base.reviewProber,
    reviewRoutes: base.reviewRoutes,
    schedules: bench.schedules,
    botPrRisks: bench.botPrRisks,
    updates: config.selfUpdate.enabled ? bench.updates : undefined,
    graph: bench.graph,
    tickets: bench.tickets,
    localRun: { noteAlive: () => late.get().localRun.noteAlive() },
    localValidations: { sweep: () => late.get().localValidations.sweep() },
    ...localQueueHarnessDeps(config, late),
    localValidationTickets: { run: () => late.get().localValidationTickets.run() },
    goalIntake: () => discussionIntake(base.discussions),
    remoteRuns: reads.remoteRuns,
    landings: fleet.landings,
    recovery: fleet.recovery,
    escalations: fleet.escalations,
    fleet: fleet.agents,
    pool: bench.pool,
    discussionPulls: base.discussionPulls,
    supervisorTimers: { run: () => late.get().postMerge.timers.run() },
    ...supervisorPulseDesks(supervisor, envs, errors),
    heartbeatIntervalMs: config.heartbeatIntervalMs,
    idleHeartbeatIntervalMs: config.idleHeartbeatIntervalMs,
    stuckCycleAfterMs: opts.stuckCycleAfterMs,
    timings: base.timings,
    pulseLedger: base.pulseLedger,
    readLanes: { hotMaxAgeMs: config.hotReadMaxAgeMs, coldMaxAgeMs: config.coldReadMaxAgeMs },
    errors,
    runtime: runtimeControl,
    prWatchLabel: watchLabel,
    modelPins:
      config.labelPrefix && config.agentModels
        ? { labelPrefix: config.labelPrefix, models: config.agentModels }
        : undefined,
    upNextOverrideTtlMs: config.upNextOverrideTtlMs,
    supervisors: supervisor.desk,
  });
}

function wireAgentEvents(
  { store, errors, worktrees }: Foundation,
  { agents, escalations }: Fleet,
  supervisors: SupervisorDeps,
): void {
  agents.on('waiting', ({ agentId, taskId, reason, ask }) => {
    if (store.escalations.listOpenEscalations().some((e) => e.agentId === agentId)) return;
    if (ask === undefined && store.features.openQuestionOfAgent(agentId) !== null) return;
    withdrawAgentQuestion(supervisors, agentId);
    if (takeAsk(supervisors, { agentId, taskId, ask })) return;
    escalations.create({ prompt: reason, ...agentCard(store, { agentId, taskId, ask }) });
  });

  agents.on('responded', ({ agentId }) => withdrawAgentQuestion(supervisors, agentId));

  wireBlocks(store, agents, escalations, { takeBlock: (block, taskId) => takeBlock(supervisors, block, taskId) });

  agents.on('status', ({ agentId, status }) => {
    if (status === 'killed') escalations.dismissEscalationsForAgent(agentId, 'agent killed');
  });
  agents.on('done', ({ agentId, status, by }) => {
    escalations.dismissEscalationsForAgent(
      agentId,
      status === 'failed'
        ? 'agent failed'
        : by === 'operator'
          ? 'operator marked the work complete'
          : by === 'expiry'
            ? 'nobody answered the stop, so the harness recorded the work complete'
            : 'agent finished its work',
    );
  });

  agents.on('reaped', ({ taskId }) => {
    const task = store.tasks.getTask(taskId);
    const branch = task?.branch;
    if (!branch) return;
    if (store.tasks.hasActiveTaskOnBranch(branch, taskId)) return;
    void worktrees.remove(branch).catch((err: Error) => {
      errors.record({ source: 'agent', message: `Failed to release the worktree slot for ${branch}: ${err.message}` });
    });
  });
}

function wirePulse(config: Config, base: Foundation, fleet: Fleet, harness: Harness, supervisors: SupervisorDeps) {
  const { store, errors, worktrees, runtimeControl } = base;
  const { agents } = fleet;
  wireAgentEvents(base, fleet, supervisors);

  const localCycles = new CycleTrigger({
    run: () => harness.runCycle('local'),
    ready: () => store.open,
    errors,
  });
  agents.on('done', () => localCycles.request());
  agents.on('reaped', () => localCycles.request());

  const pets = new PetKeeper(store, config.pets);
  const prewarm = new PrewarmDesk({
    worktrees,
    upcoming: () => harness.upcoming?.items ?? [],
    enabled: () => config.prewarmWorktrees && harness.running && !runtimeControl.paused,
    errors,
  });
  harness.on('cycle:end', () => {
    try {
      pets.scan();
    } catch (err) {
      errors.record({ source: 'cycle', message: `Pet scan failed: ${(err as Error).message}` });
    }
    // Deliberately not awaited: a cycle that waited for the warming would have moved the wait it
    // exists to remove back onto the critical path. → docs/spec/execution.md
    prewarm.run();
  });
  const fleetStall = new FleetStallWatch({ errors, afterCycles: config.fleetStallCycles });
  harness.on('cycle:end', (report) => {
    const plan = harness.upcoming;
    if (!cycleRan(report) || plan?.cycleId !== report.cycleId) return;
    fleetStall.observe({
      at: report.at,
      dispatching: plan.items.filter((i) => i.status === 'dispatching').map((i) => i.origin),
      paused: runtimeControl.paused,
      limitParked: agents.limitedAgentIds().length > 0,
      decisions: store.decisions.listCycleDecisions(report.cycleId),
    });
  });
  return { localCycles, pets, town: wireTown(config, base, harness), fleetStall };
}
