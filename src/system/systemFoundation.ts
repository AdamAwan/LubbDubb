import type { Autonomy } from '../autonomy/autonomy.js';
import type { ProjectSkills } from '../skills/projectSkills.js';
import type { Prepare } from '../localQueue/prepare.js';
import type { LocalQueueDesk } from '../localQueue/desk.js';
import { tmpdir } from 'node:os';
import type { AskSnapshot, PrReadInputs } from '../asks/queue.js';
import { dirname, join } from 'node:path';
import type { Config } from '../config/config.js';
import { DiscussionFiles, discussionRepoFolder } from '../discussions/discussionFile.js';
import { DiscussionPullDesk } from '../discussions/pullDesk.js';
import { recordIssueComments } from '../sink/issueCommentsSent.js';
import { Store } from '../store/store.js';
import { systemClock } from '../store/context.js';
import { RuntimeHealthWatch, SlowReadTally, TimingLedger, type LoopDelaySampler } from '../runtimeHealth.js';
import { CompositeConnector } from '../integrations/compositeConnector.js';
import { buildIntegrations } from '../integrations/registry.js';
import type { PoolTransport } from '../pool/transport.js';
import type { ActionSink } from '../sink/actionSink.js';
import type { TicketFiler } from '../tickets/filing.js';
import type { UpstreamIssues } from '../tickets/upstream.js';
import type { CiEvidenceReader } from '../ci/ciEvidence.js';
import { defaultPoolSize, WorktreeManager, type Worktrees } from '../worktree/worktreeManager.js';
import { GitCliObserver, type GitObserver } from '../git/gitObserver.js';
import { CloneUpkeepDesk, GitCloneKeeper, type CloneKeeper } from '../git/cloneUpkeep.js';
import { HistoryRetentionDesk } from '../retention/historyRetention.js';
import { RecordingRetentionDesk } from '../retention/recordingRetention.js';
import { V1BackupRetentionDesk } from '../retention/v1BackupRetention.js';
import { isDefaultDbPath } from '../store/v1Database.js';
import { PulseLedger } from './pulseLedger.js';
import { AreaPathDirectory } from '../intake/areaPaths.js';
import { AgentManager } from '../agents/agentManager.js';
import { buildClaudeStreamArgs, buildInitialMessage, buildResumeMessage } from '../agents/agentProtocol.js';
import { defaultSpawner, StreamJsonSession, type Spawner } from '../agents/streamJsonSession.js';
import { FileEventsSpool } from '../agents/fileEvents.js';
import { AttachmentFiles } from '../jobs/attachmentFiles.js';
import { wirePostMerge, type PostMerge } from '../supervisor/postMerge.js';
import type { SupervisorDeps } from '../supervisor/deps.js';
import type { SessionFactory } from '../agents/session.js';
import { killProcessTree, type ProcessReaper } from '../agents/processTree.js';
import { EscalationInbox } from '../escalation/escalationInbox.js';
import { ProposalDesk } from '../proposals/proposalDesk.js';
import type { EnvironmentHealthProber } from '../environments/healthProber.js';
import type { AppErrorReader } from '../appErrors/reader.js';
import { CommandAppErrorDetailRunner, type AppErrorDetailRunner } from '../appErrors/detailCommand.js';
import type { ReviewProber } from '../review/reviewedElsewhere.js';
import type { EnvironmentProber } from '../environments/prober.js';
import type { EnvironmentObserver } from '../environments/observer.js';
import type { ScriptRunner } from '../sources/scriptRunner.js';
import type { QuestionBrain } from '../sources/questionBrain.js';
import { WatchDryRun } from '../environments/watchDryRun.js';
import type { WatchAsks } from '../environments/watchAsks.js';
import type { StateReader } from '../validation/remote/stateReader.js';
import type { BundledPlaywright } from '../validation/local/policy.js';
import { StateQueryDesk } from '../validation/remote/stateQueries.js';
import { RemoteReadingDesk } from '../validation/remote/readings.js';
import { RemoteListingDesk } from '../validation/remote/listing.js';
import type { TenantKeeper } from '../validation/remote/tenants.js';
import type { LoadedExtension } from '../extensions/contract.js';
import { buildExtensionHost, checkLoadedExtensions, type ExtensionHost } from '../extensions/host.js';
import type { ExtensionSlots } from '../extensions/slots.js';
import { checkTenantExtension } from '../validation/remote/extensionTenants.js';
import { checkReadingExtensions } from '../environments/readingExtensions.js';
import { ExtensionAppErrorDetailRunner, RoutedAppErrorDetail } from '../appErrors/extensionReader.js';
import { buildReviewSeams, checkReviewExtension } from '../review/extensionReview.js';
import { checkFeatureExtension } from '../supervisor/feature/featureOf.js';
import { checkModuleExtension } from '../supervisor/module/moduleOf.js';
import { ClaudePluginCli, PluginDesk, type PluginCli } from '../plugin/desk.js';
import { installRoot } from '../selfUpdate/buildStanding.js';
import { PERMISSION_PROMPT_TOOL } from '../mcp/names.js';
import { PermissionDesk } from '../agents/permissionDesk.js';
import { PrAssignDesk } from '../pr/prAssignAsk.js';
import { RecoveryDesk } from '../agents/recoveryDesk.js';
import { ActionExecutor } from '../executor/actionExecutor.js';
import { lessonLabelFor, watchLabelFor } from '../watchLabels.js';
import { Harness } from '../harness.js';
import { RuntimeControl } from '../runtimeControl.js';
import { LocalRunner } from '../localRun/runner.js';
import { LocalValidationDesk } from '../validation/local/desk.js';
import type { LocalValidationAutoPress } from '../validation/local/auto.js';
import type { LocalValidationTicketDesk } from '../validation/local/ticket.js';
import { LocalRunWatch } from '../localRun/watch.js';
import type { PortLister } from '../localRun/ports.js';
import { ErrorLog, type ErrorRecorder } from '../errorLog.js';
import type { ErrorLogEntry } from '../types.js';
import type { Fleet } from './systemFleet.js';
import type { BenchDesks, EnvironmentDesks, IntakeDesks, LessonDesks } from './systemDesks.js';
import type { LocalRuns } from './systemLocalRuns.js';
import type { ListenClock } from '../listen/listener.js';
import type { PrioritiesBrain } from '../priorities/brain.js';
import type { StandupBrain } from '../standup/brain.js';
import type { SignalsBrain } from '../signals/brain.js';
import type { InboxBrain } from '../inbox/runner.js';
import type { TeamsScanner } from '../inbox/teams.js';
import type { SupervisorTranscripts } from '../supervisor/transcript.js';
import type { SupervisorBrain } from '../supervisor/brain.js';

// → docs/spec/overview.md

export interface BuildOptions {
  sink?: ActionSink;
  ciEvidence?: CiEvidenceReader;
  streamSpawner?: Spawner;
  reapProcessTree?: ProcessReaper;
  gitObserver?: GitObserver;
  portLister?: PortLister;
  /** How the local queue prepares a run's checkout; a test injects one. → docs/spec/local-queue.md#up-to-date */
  localQueuePrepare?: Prepare;
  /** Whether the product answers at `localQueue.url`; a test injects one. */
  localQueueProbe?: (url: string) => Promise<boolean>;
  worktrees?: Worktrees;
  remoteFetch?: () => Promise<void>;
  /** The project clone's housekeeping; real only when no git or agent-transport fake is injected. */
  cloneKeeper?: CloneKeeper;
  environmentProber?: EnvironmentProber;
  environmentHealthProber?: EnvironmentHealthProber;
  appErrorReader?: AppErrorReader;
  /** Runs an environment's `errors.detail` for the triage agent; a test injects `FakeAppErrorDetailRunner`. */
  appErrorDetailRunner?: AppErrorDetailRunner;
  reviewProber?: ReviewProber;
  environmentObserver?: EnvironmentObserver;
  /** Runs a supervisor's source script; the default runs it with `node`. → docs/spec/source-reads.md */
  scriptRunner?: ScriptRunner;
  questionBrain?: QuestionBrain;
  stateReader?: StateReader;
  /** What the bundled Playwright MCP server resolves to; a test injects a broken one. */
  browserBundle?: () => BundledPlaywright | string;
  tenants?: TenantKeeper;
  /** What `loadExtensions` read from `config.extensions`. */
  extensions?: readonly LoadedExtension[];
  pluginCli?: PluginCli;
  /** The project's skills as boot found them; with none given, only its `.claude/skills` folders. */
  projectSkills?: ProjectSkills;
  errorMirror?: (entry: ErrorLogEntry) => void;
  /** The event-loop delay histogram the runtime watch reads; `perf_hooks`' own unless a test injects one. */
  loopDelaySampler?: LoopDelaySampler;
  /** The clock store reads, cycle steps and state builds are timed on; `performance.now` unless a test injects one. */
  timingClock?: () => number;
  configFile?: string;
  projectConfigFile?: string;
  upstream?: UpstreamIssues;
  poolTransport?: PoolTransport;
  bootedAt?: string;
  /** The listen loop's clock and timers; real unless a test injects `FakeListenClock`. */
  listenClock?: ListenClock;
  /** Overrides the harness's stuck-cycle threshold. Injected by tests; nothing else sets it. */
  stuckCycleAfterMs?: number;
  /** What runs a supervisor's turn; a headless `claude` unless a test injects a scripted one. */
  supervisorBrain?: SupervisorBrain;
  /**
   * What launches the real brain's `claude`. Left out, it is the agent spawner only where nothing is
   * faked and no test runner is present; anywhere else a launch is refused. → docs/spec/runtime.md#fakes
   */
  supervisorSpawner?: Spawner;
  /** What runs the priorities turn; a headless `claude` where one may launch. → docs/spec/priorities.md#the-turn */
  prioritiesBrain?: PrioritiesBrain;
  /** What writes the standup update; a headless `claude` where one may launch. → docs/spec/standup.md#the-turn */
  standupBrain?: StandupBrain;
  /** What refreshes the project signals; a headless `claude` where one may launch. → docs/spec/signals.md#the-turn */
  signalsBrain?: SignalsBrain;
  /** What runs the inbox sorting turn; a headless `claude` where one may launch. → docs/spec/inbox.md#sorting-a-drop */
  inboxBrain?: InboxBrain;
  /** What reads Teams for the inbox; a headless `claude` with the Teams MCP server where one may launch. → docs/spec/inbox.md#teams */
  teamsScanner?: TeamsScanner;
  /** Where a supervisor's saved conversation is read; Claude Code's own session files unless a test injects one. */
  supervisorTranscripts?: SupervisorTranscripts;
}

/** Components a later phase builds, reached only from closures that run after that phase. */
export interface Late {
  agents: AgentManager;
  escalations: EscalationInbox;
  permissions: PermissionDesk;
  recovery: RecoveryDesk;
  proposals: ProposalDesk;
  executor: ActionExecutor;
  filing: TicketFiler;
  watchDryRun: WatchDryRun;
  watchAsks: WatchAsks;
  stateQueries: StateQueryDesk;
  remoteReadings: RemoteReadingDesk;
  remoteListings: RemoteListingDesk;
  remoteRuns: EnvironmentDesks['remoteRuns'];
  remoteIntents: EnvironmentDesks['remoteIntents'];
  lessonOutcomes: LessonDesks['lessonOutcomes'];
  harness: Harness;
  localRun: LocalRunner;
  localRunWatch: LocalRunWatch;
  localQueue: LocalQueueDesk;
  localValidations: LocalValidationDesk;
  localValidationAuto: LocalValidationAutoPress;
  localValidationTickets: LocalValidationTicketDesk;
  prAssign: PrAssignDesk;
  postMerge: PostMerge;
  autonomy: Autonomy;
  askSnapshot(): AskSnapshot;
  prInputs(): PrReadInputs;
}

export interface LateBinding {
  bind(parts: Late): void;
  get(): Late;
}

export function lateBinding(): LateBinding {
  let bound: Late | undefined;
  return {
    bind(parts) {
      bound = parts;
    },
    get() {
      if (bound === undefined) throw new Error('A late-bound component was read before buildSystem finished.');
      return bound;
    },
  };
}

export function lateParts({ fleet, envs, lessons, bench, harness, local, intake, system, reads }: LatePhases): Late {
  return {
    postMerge: wirePostMerge(system.supervisor.deps, system.errors),
    autonomy: system.supervisor.deps.autonomy,
    agents: fleet.agents,
    escalations: fleet.escalations,
    permissions: fleet.permissions,
    recovery: fleet.recovery,
    proposals: fleet.proposals,
    executor: fleet.executor,
    filing: bench.filing,
    watchDryRun: envs.watchDryRun,
    watchAsks: envs.watchAsks,
    stateQueries: envs.stateQueries,
    remoteReadings: envs.remoteReadings,
    remoteListings: envs.remoteListings,
    remoteRuns: envs.remoteRuns,
    remoteIntents: envs.remoteIntents,
    lessonOutcomes: lessons.lessonOutcomes,
    harness,
    localRun: local.localRun,
    localRunWatch: local.localRunWatch,
    localQueue: system.localQueue,
    localValidations: local.localValidations,
    localValidationAuto: local.localValidationAuto,
    localValidationTickets: local.localValidationTickets,
    prAssign: intake.prAssign,
    ...reads,
  };
}

interface LatePhases {
  fleet: Fleet;
  envs: EnvironmentDesks;
  lessons: LessonDesks;
  bench: BenchDesks;
  harness: Harness;
  local: LocalRuns;
  intake: Pick<IntakeDesks, 'prAssign'>;
  system: { supervisor: { deps: SupervisorDeps }; errors: ErrorRecorder; localQueue: LocalQueueDesk };
  reads: Pick<Late, 'askSnapshot' | 'prInputs'>;
}

export function buildPluginDesk(config: Config, opts: BuildOptions, errors: ErrorLog): PluginDesk {
  return new PluginDesk({
    cli: opts.pluginCli ?? new ClaudePluginCli(config.claudeCommand),
    legacySkillPath: config.validation.desktopSkillPath,
    outDir: join(dirname(config.validation.desktopCredentialPath), 'plugin'),
    credentialPath: config.validation.desktopCredentialPath,
    harnessRoot: installRoot(),
    errors,
  });
}

export type Foundation = ReturnType<typeof buildFoundation>;

export function foundationParts(base: Foundation) {
  const { worktrees, cloneUpkeep, retention, discussions, discussionPulls, pulseLedger } = base;
  return { worktrees, cloneUpkeep, retention, discussions, discussionPulls, pulseLedger };
}

// A test faking any of git or the agent transport gets no housekeeping on the checkout it runs in.
function realClone(opts: BuildOptions): boolean {
  return [opts.worktrees, opts.gitObserver, opts.streamSpawner].every((o) => o === undefined);
}

/** The detail query, routed per environment between `errors.detail` and the extension. */
function appErrorDetails(
  config: Config,
  opts: BuildOptions,
  extensions: ExtensionHost<ExtensionSlots>,
): RoutedAppErrorDetail {
  return new RoutedAppErrorDetail(
    config.environments,
    extensions,
    opts.appErrorDetailRunner ?? new CommandAppErrorDetailRunner(config.repoRoot),
    new ExtensionAppErrorDetailRunner(extensions),
  );
}

function retentionDesks(config: Config, store: Store, errors: ErrorLog) {
  return {
    retention: new HistoryRetentionDesk({
      store,
      retentionDays: config.historyRetentionDays,
      decisionRetentionDays: config.decisionRetentionDays,
      feedRetentionDays: config.supervisor.feedRetentionDays,
      errors,
    }),
    recordingRetention: new RecordingRetentionDesk({
      store,
      validationRoot: config.validationRoot,
      retentionDays: config.recordingRetentionDays,
      errors,
    }),
    v1BackupRetention: isDefaultDbPath(config.dbPath) ? new V1BackupRetentionDesk({ errors }) : undefined,
  };
}

function checkExtensions(config: Config, opts: BuildOptions): void {
  checkLoadedExtensions(config, opts.extensions);
  checkTenantExtension(config.environments, opts.extensions);
  checkReadingExtensions(config.environments, opts.extensions);
  checkReviewExtension(config.review, opts.extensions);
  checkFeatureExtension(config.supervisor.featureExtension, opts.extensions);
  checkModuleExtension(config.supervisor.moduleExtension, opts.extensions);
}

export function buildFoundation(config: Config, opts: BuildOptions) {
  checkExtensions(config, opts);
  const reads = new SlowReadTally(opts.timingClock);
  const store = new Store(config.dbPath, systemClock, reads);
  for (const id of store.agentSpans.openAgentIds()) store.agentSpans.close(id, store.agents.lastSeenAt(id) ?? '');
  store.mcpCalls.compactMcpCallArgs(config.mcpArgsRetentionDays, true);
  store.surfaceReach.pruneSurfaceReach(true);
  const now = (): string => new Date().toISOString();
  const errors = new ErrorLog(store, opts.errorMirror);
  const extensions = buildExtensionHost(config, opts.extensions, errors);
  const timings = new TimingLedger(opts.timingClock);
  const runtimeHealth = new RuntimeHealthWatch({ errors, reads, timings, sampler: opts.loopDelaySampler });
  const integrations = buildIntegrations(config.integrations, { store, config, now, errors });
  const connector = new CompositeConnector(integrations, now, {
    hotMaxAgeMs: config.hotReadMaxAgeMs,
    coldMaxAgeMs: config.coldReadMaxAgeMs,
  });
  const areaPaths = new AreaPathDirectory(connector, { now: () => Date.now(), errors });
  const runtimeControl = new RuntimeControl(config.maxConcurrentAgents, config.startPaused);

  const worktrees =
    opts.worktrees ??
    new WorktreeManager(
      config.repoRoot,
      config.worktreeRoot,
      {
        get size() {
          // Grown by the shelves, not shared with them: a held slot the cap did not
          // account for is a dispatch refused for want of a directory, forever.
          return defaultPoolSize(runtimeControl.cap) + store.shelves.countOpenWithBranch();
        },
        held: (branch) =>
          store.tasks.findActiveTaskByBranch(branch) !== null || store.shelves.openOnBranch(branch) !== null,
      },
      config.localRunRoot,
      errors,
    );
  const discussions = new DiscussionFiles({ dir: config.discussionsDir, repo: discussionRepoFolder(config), errors });
  const gitObserver = opts.gitObserver ?? new GitCliObserver(config.repoRoot, errors);
  const keeper = opts.cloneKeeper ?? (realClone(opts) ? new GitCloneKeeper(config.repoRoot) : undefined);
  const cloneUpkeep = keeper === undefined ? undefined : new CloneUpkeepDesk({ keeper, errors });
  const { retention, recordingRetention, v1BackupRetention } = retentionDesks(config, store, errors);
  return {
    store,
    now,
    errors,
    extensions,
    ...buildReviewSeams(config, { host: extensions, store, errors, prober: opts.reviewProber }),
    runtimeHealth,
    timings,
    pulseLedger: new PulseLedger(),
    connector,
    sink: recordIssueComments(opts.sink ?? connector, (issue, ref) =>
      store.issueComments.recordIssueCommentSent(issue, ref),
    ),
    areaPaths,
    runtimeControl,
    worktrees,
    gitObserver,
    cloneUpkeep,
    retention,
    recordingRetention,
    v1BackupRetention,
    appErrorDetails: appErrorDetails(config, opts, extensions),
    watchLabel: watchLabelFor(config.labelPrefix),
    lessonReading: { reviewAreas: config.reviewAreas, lessonLabel: lessonLabelFor(config.labelPrefix) },
    discussions,
    discussionPulls: new DiscussionPullDesk({
      discussions,
      comments: connector,
      sent: (issue) => store.issueComments.issueCommentRefs(issue),
      errors,
    }),
  };
}

type ArgsBuilder = (opts: {
  sessionId: string;
  resume: boolean;
  mcpConfigPath: string | null;
  extraAllowedTools: string[];
  model: string | null;
  effort: string | null;
  permissionMode: string | null;
}) => string[];

export type AgentRuntime = ReturnType<typeof buildAgentRuntime>;

export function buildAgentRuntime(config: Config, opts: BuildOptions, { errors, runtimeHealth }: Foundation) {
  const realTransport = opts.streamSpawner === undefined;
  const reapTree: ProcessReaper =
    opts.reapProcessTree ??
    (realTransport
      ? (pid) =>
          runtimeHealth.timings.timeWork('process tree reap', () =>
            killProcessTree(pid, (message) => errors.record({ source: 'agent', message })),
          )
      : () => {});
  const spawner = opts.streamSpawner ?? defaultSpawner;
  const streamFactory: SessionFactory = (spec) =>
    new StreamJsonSession(spec, spawner, reapTree, config.agentSilenceParkMs);

  const attachments = new AttachmentFiles(config.attachmentRoot);
  const additionalDirectories = [config.attachmentRoot, config.validationRoot];

  const perm = config.agentPermissionMode;
  const extraArgs = config.claudeArgs;
  const allowedTools = config.agentAllowedTools;
  const permissionPromptTool = PERMISSION_PROMPT_TOOL;

  const agentSetup = {
    buildArgs: (({ sessionId, resume, mcpConfigPath, extraAllowedTools, model, effort, permissionMode }) =>
      buildClaudeStreamArgs({
        permissionMode: permissionMode ?? perm,
        extraArgs,
        allowedTools,
        additionalDirectories,
        sessionId,
        resume,
        fileEvents: true,
        mcpConfigPath,
        extraAllowedTools,
        permissionPromptTool,
        model: model ?? undefined,
        effort: effort ?? undefined,
      })) as ArgsBuilder,
    factory: streamFactory,
    initialInput: (task: Parameters<typeof buildInitialMessage>[0]) => buildInitialMessage(task),
    resumeInput: buildResumeMessage,
  };

  const fileEvents = new FileEventsSpool(join(tmpdir(), 'lubbdubb', 'events'));
  return { realTransport, reapTree, attachments, agentSetup, fileEvents, spawner };
}
