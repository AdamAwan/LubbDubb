import { prRefStyle } from '../pr/prRef.js';
import type { Config } from '../config/config.js';
import { buildPoolTransport, worldScope } from '../integrations/registry.js';
import { PoolDesk } from '../pool/poolDesk.js';
import { harnessBuild, harnessVersion } from '../pool/harnessVersion.js';
import { ticketFiler } from '../tickets/filing.js';
import { ghCliUpstreamIssues } from '../tickets/upstream.js';
import { fetchRemote } from '../git/gitCli.js';
import { boundedFetch, CYCLE_FETCH_WAIT_MS } from '../git/boundedFetch.js';
import { PlanReconciler } from '../plans/planReconciler.js';
import { AppraisalDesk } from '../intake/appraisalDesk.js';
import { TrackerFieldsDesk } from '../tickets/trackerFieldsDesk.js';
import { TicketSweep } from '../tickets/sweep.js';
import { trackerCoordinates } from '../mcp/findings.js';
import { PrNamingDesk } from '../pr/prNamingDesk.js';
import { PrBodyEditDesk } from '../pr/prBodyEditDesk.js';
import { PrDescriptionDesk } from '../pr/prDescriptionDesk.js';
import { PrAnswersDesk, answersBlockFor } from '../pr/prAnswersDesk.js';
import { DeliveryCloseOutDesk } from '../delivery/closeOutDesk.js';
import { UnwatchedChildDesk } from '../features/unwatchedDesk.js';
import { ValidationAskDesk } from '../validation/askDesk.js';
import { ValidationReadyDesk } from '../validation/readyDesk.js';
import { SpendBurnDesk } from '../insights/spendBurnDesk.js';
import { readInsightsPage } from '../insights/readInsights.js';
import { poolWeekOf } from '../pool/week.js';
import { RunwayDesk } from '../supply/runwayDesk.js';
import { BranchReapDesk } from '../pr/branchReapDesk.js';
import { EnvironmentDesk } from '../environments/environmentDesk.js';
import { AppErrorDesk } from '../appErrors/desk.js';
import { CommandAppErrorReader, type AppErrorReader } from '../appErrors/reader.js';
import { AppErrorLinker } from '../appErrors/linker.js';
import { AppErrorTrackerDesk } from '../appErrors/tracker.js';
import { appErrorView, CurrentAppErrors } from '../appErrors/current.js';
import { AppErrorTriageDesk } from '../appErrors/triageDesk.js';
import { LessonDesk } from '../lessons/lessonDesk.js';
import { LessonOutcomeDesk } from '../lessons/outcomeDesk.js';
import { LessonParent } from '../lessons/lessonParent.js';
import { LessonPrReading } from '../lessons/lessonPrs.js';
import { CommandEnvironmentHealthProber } from '../environments/healthProber.js';
import { CommandEnvironmentProber, type EnvironmentProber } from '../environments/prober.js';
import { ExtensionEnvironmentProber, RoutedEnvironmentProber } from '../environments/extensionProber.js';
import { ExtensionEnvironmentObserver, RoutedEnvironmentObserver } from '../environments/extensionObserver.js';
import { ExtensionAppErrorReader, RoutedAppErrorReader } from '../appErrors/extensionReader.js';
import { CommandEnvironmentObserver, type EnvironmentObserver } from '../environments/observer.js';
import { WatchDryRun } from '../environments/watchDryRun.js';
import { CommandStateReader } from '../validation/remote/stateReader.js';
import { StateQueryDesk } from '../validation/remote/stateQueries.js';
import { RemoteValidationDesk } from '../validation/remote/desk.js';
import { RemoteRunDesk } from '../validation/remote/run.js';
import { RemoteIntentDesk } from '../validation/remote/intent.js';
import type { ProposalDesk } from '../proposals/proposalDesk.js';
import { RemoteReadingDesk } from '../validation/remote/readings.js';
import { RemoteListingDesk } from '../validation/remote/listing.js';
import { CommandTenantKeeper, tenantLogRoot } from '../validation/remote/tenants.js';
import { ExtensionTenantKeeper, RoutedTenantKeeper } from '../validation/remote/extensionTenants.js';
import { WatchDesk } from '../environments/watchDesk.js';
import { WatchAsks } from '../environments/watchAsks.js';
import { PrWatchDesk } from '../pr/prWatchDesk.js';
import { PrWorkItemDesk } from '../pr/prWorkItemDesk.js';
import { PrAssignDesk } from '../pr/prAssignAsk.js';
import { ScheduleDesk } from '../schedules/scheduleDesk.js';
import { UpdateDesk } from '../selfUpdate/updateDesk.js';
import { issueWatchGateReason } from '../dispatcher/issuePickup.js';
import { bundleRefusal } from '../validation/local/policy.js';
import type { BuildOptions, Foundation } from './systemFoundation.js';
import { BotPrReader } from '../botPrs/reader.js';
import { BotPrRiskDesk } from '../botPrs/riskDesk.js';
import type { Fleet } from './systemFleet.js';
import type { Channels } from './system.js';

// → docs/spec/overview.md

export type IntakeDesks = ReturnType<typeof buildIntakeDesks>;

export function buildIntakeDesks(config: Config, opts: BuildOptions, base: Foundation, { prompts }: Channels) {
  const { store, sink, errors, gitObserver, worktrees, watchLabel } = base;
  const plans = new PlanReconciler({
    store,
    git: gitObserver,
    sink,
    planning: config.planning,
    defaultBranch: config.defaultBranch,
    prRefStyle: prRefStyle(config.integrations.sourceControl),
    fetch: boundedFetch(opts.gitObserver ? undefined : () => fetchRemote(config.repoRoot), {
      waitMs: CYCLE_FETCH_WAIT_MS,
      errors,
      what: 'Plan reconciliation',
    }),
    errors,
  });

  const appraisals = new AppraisalDesk({ store, sink, errors });
  const trackerFields = new TrackerFieldsDesk({ store, slots: base.connector, errors });
  const prAuthorConfigured = config.ownWorkOnly && config.userId !== undefined;
  const naming = new PrNamingDesk({
    sink,
    defaultBranch: config.defaultBranch,
    prAuthorConfigured,
    template: prompts.render('pr-title', {}),
    errors,
  });
  const prDescriptions = new PrDescriptionDesk({
    sink,
    store,
    errors,
    answersBlock: answersBlockFor(store, config.prAnswers.enabled),
  });
  const prAnswers = new PrAnswersDesk({ sink, store, enabled: config.prAnswers.enabled, errors });
  const prBodyEdits = new PrBodyEditDesk({ store });

  const prWatch = new PrWatchDesk({
    sink,
    store,
    watchLabel,
    legacyIgnoreLabel: config.labelPrefix ? `${config.labelPrefix}-ignore` : '',
    errors,
  });

  const prWorkItems = new PrWorkItemDesk({
    sink,
    store,
    prAuthorConfigured,
    errors,
  });

  const branchReaps = new BranchReapDesk({
    sink,
    store,
    worktrees,
    defaultBranch: config.defaultBranch,
    prAuthorConfigured,
    errors,
  });
  const prAssign = new PrAssignDesk({ store, sink, errors, operator: config.userId, prAuthorConfigured });
  return {
    plans,
    appraisals,
    trackerFields,
    naming,
    prDescriptions,
    prAnswers,
    prBodyEdits,
    prWatch,
    prWorkItems,
    branchReaps,
    prAssign,
  };
}

export type EnvironmentDesks = ReturnType<typeof buildEnvironmentDesks>;

export function buildEnvironmentDesks(
  config: Config,
  opts: BuildOptions,
  base: Foundation,
  proposals: Pick<ProposalDesk, 'accept'>,
) {
  const { store, sink, errors, gitObserver, extensions } = base;
  const environmentObserver = new RoutedEnvironmentObserver(
    config.environments,
    opts.environmentObserver ?? new CommandEnvironmentObserver(config.repoRoot),
    new ExtensionEnvironmentObserver(extensions),
  );
  const prober = environmentProber(config, opts, base);
  const watchAsks = new WatchAsks({ store, environments: config.environments, errors });
  const environments = new EnvironmentDesk({
    store,
    environments: config.environments,
    prober,
    healthProber: opts.environmentHealthProber ?? new CommandEnvironmentHealthProber(config.repoRoot),
    git: gitObserver,
    sink,
    integrationBranch: config.defaultBranch,
    probeIntervalMs: config.environmentProbeIntervalMs,
    healthIntervalMs: config.environmentHealthIntervalMs,
    watch: new WatchDesk({
      store,
      environments: config.environments,
      observer: environmentObserver,
      probeIntervalMs: config.environmentProbeIntervalMs,
      watchIntervalMs: config.watchIntervalMs,
      asks: watchAsks,
      errors,
    }),
    errors,
  });
  const appErrors = new AppErrorDesk({
    store,
    environments: config.environments,
    reader: appErrorReader(config, opts, base),
    intervalMs: config.appErrorIntervalMs,
    errors,
  });
  const appErrorTracker = new AppErrorTrackerDesk({
    tickets: store.appErrorTickets,
    sink,
    canFile: () => trackerCoordinates(config) !== null,
    view: () => appErrorView(store, config, Date.now()),
    reads: () => store.appErrors.listReads(),
    errors,
  });

  const linker = new AppErrorLinker({ git: gitObserver, errors });
  const appErrorPayloads = new CurrentAppErrors({ store, config, linker });
  const appErrorTriage = new AppErrorTriageDesk({
    store,
    environments: config.environments,
    perDay: () => config.appErrorTriagePerDay,
    current: appErrorPayloads,
    view: () => appErrorView(store, config, Date.now()),
    knownChangedFiles: linker.knownChangedFiles,
    detailQuery: (environment) => base.appErrorDetails.command(environment),
    errors,
  });

  const watchDryRun = new WatchDryRun({
    store,
    environments: config.environments,
    observer: environmentObserver,
    asks: watchAsks,
  });
  return {
    environments,
    appErrors,
    appErrorTracker,
    watchDryRun,
    watchAsks,
    appErrorPayloads,
    appErrorTriage,
    environmentObserver,
    ...buildRemoteValidationDesks(config, opts, base, { observer: environmentObserver, prober }, proposals),
  };
}

/** The `at` prober every desk asks, routed per environment between its command and the extension. */
function environmentProber(config: Config, opts: BuildOptions, base: Foundation): EnvironmentProber {
  return new RoutedEnvironmentProber(
    config.environments,
    opts.environmentProber ?? new CommandEnvironmentProber(config.repoRoot),
    new ExtensionEnvironmentProber(base.extensions),
  );
}

/** The errors reader, routed per environment between `errors.list` and the extension. */
function appErrorReader(config: Config, opts: BuildOptions, base: Foundation): AppErrorReader {
  return new RoutedAppErrorReader(
    config.environments,
    opts.appErrorReader ?? new CommandAppErrorReader(config.repoRoot),
    new ExtensionAppErrorReader(base.extensions),
  );
}

export type LessonDesks = ReturnType<typeof buildLessonDesks>;

/** → docs/spec/repo-lessons.md#the-record-and-the-desk */
export function buildLessonDesks(config: Config, base: Foundation) {
  const { store, sink, errors, connector, watchLabel, lessonReading } = base;
  const lessonPrs = new LessonPrReading({ source: connector, errors });
  const lessons = new LessonDesk({
    store,
    minGoals: config.lessons.minGoals,
    ...lessonReading,
    lessonPrs,
    sink,
    errors,
  });
  const parent = new LessonParent({
    number: config.lessons.parentWorkItem,
    read: (n) => connector.readWorkItem(n),
    watchLabel,
    errors,
  });
  const lessonOutcomes = new LessonOutcomeDesk({
    store,
    sink,
    filing: ticketFiler(config, sink),
    refUrl: (ref) => connector.resolveRefUrl(ref),
    defaultBranch: config.defaultBranch,
    watchLabel,
    lessonLabel: lessonReading.lessonLabel,
    lessonPrs,
    parent,
    errors,
  });
  return { lessons, lessonOutcomes, lessonReading, lessonPrs, lessonParent: parent };
}

/** The environment desks the composed system exposes. */
export function environmentParts(envs: EnvironmentDesks) {
  return {
    watch: envs.watchDryRun,
    watchAsks: envs.watchAsks,
    stateQueries: envs.stateQueries,
    remoteValidation: envs.remoteValidation,
    appErrorTracker: envs.appErrorTracker,
    appErrorTriage: envs.appErrorTriage,
    remoteRuns: envs.remoteRuns,
    remoteIntents: envs.remoteIntents,
    remoteReadings: envs.remoteReadings,
    remoteListings: envs.remoteListings,
    appErrorPayloads: envs.appErrorPayloads,
  };
}

function buildRemoteValidationDesks(
  config: Config,
  opts: BuildOptions,
  base: Foundation,
  readings: { observer: EnvironmentObserver; prober: EnvironmentProber },
  proposals: Pick<ProposalDesk, 'accept'>,
) {
  const { store, sink, errors, gitObserver, extensions } = base;
  const stateQueries = new StateQueryDesk({
    store,
    environments: config.environments,
    reader: opts.stateReader ?? new CommandStateReader(config.repoRoot),
  });

  const remoteValidation = new RemoteValidationDesk({
    store,
    environments: config.environments,
    queries: stateQueries,
    scriptGraceMs: config.remoteValidation.scriptGraceMs,
    probeIntervalMs: config.environmentProbeIntervalMs,
    sink,
    validationRoot: config.validationRoot,
    errors,
    operatorTenants: config.remoteValidation.tenants,
  });

  const remoteRuns = new RemoteRunDesk({
    store,
    environments: config.environments,
    desk: remoteValidation,
    prober: readings.prober,
    git: gitObserver,
    tenants: new RoutedTenantKeeper(
      config.environments,
      opts.tenants ??
        new CommandTenantKeeper({
          repoRoot: config.repoRoot,
          logRoot: tenantLogRoot(config.validationRoot),
          timeoutMs: config.remoteValidation.tenantTimeoutMs,
        }),
      new ExtensionTenantKeeper(extensions),
    ),
    errors,
    operatorTenants: config.remoteValidation.tenants,
    browserRefusal: () => bundleRefusal(config.localValidation.browser, opts.browserBundle),
  });

  // A tenant preparation the last process left open. The command outlives the harness, so one still
  // running is followed, and only one that is gone is closed as not knowable from here.
  // → docs/spec/remote-validation.md#what-the-gate-shows-while-it-runs
  remoteRuns.resumeTenantPrepares();

  const remoteIntents = new RemoteIntentDesk({
    store,
    environments: config.environments,
    desk: remoteValidation,
    runs: remoteRuns,
    proposals,
    errors,
  });

  const remoteListings = new RemoteListingDesk({ store, errors });

  const remoteReadings = new RemoteReadingDesk({
    store,
    environments: config.environments,
    prober: readings.prober,
    validationRoot: config.validationRoot,
    errors,
  });
  return { stateQueries, remoteValidation, remoteRuns, remoteIntents, remoteListings, remoteReadings };
}

export type BenchDesks = ReturnType<typeof buildBenchDesks>;

export function buildBenchDesks(
  config: Config,
  opts: BuildOptions,
  base: Foundation,
  _channels: Channels,
  { sequenceWatchPolicy }: Fleet,
) {
  const { store, connector, sink, errors, runtimeControl } = base;
  const closeOuts = new DeliveryCloseOutDesk(store, config.environments, () => sink.canCloseIssue());

  const unwatchedChildren = new UnwatchedChildDesk({
    store,
    containerTypes: config.issueContainerTypes,
    watched: (issue) => issueWatchGateReason(issue, sequenceWatchPolicy) === null,
    errors,
  });

  const validationAsks = new ValidationAskDesk(store);

  const validationReady = new ValidationReadyDesk(store, config.environments);

  const burn = new SpendBurnDesk(store, config.spendBurn, config.agentModels);

  const runway = new RunwayDesk(store, config.runway);

  const schedules = new ScheduleDesk({ store, errors });

  const updates = new UpdateDesk({
    store,
    runtimeControl,
    errors,
    remote: config.selfUpdate.remote,
    branch: config.selfUpdate.branch,
    checkIntervalMs: config.selfUpdate.checkIntervalMs,
    autoUpdate: config.selfUpdate.autoUpdate,
    drainDeadlineMs: config.selfUpdate.drainDeadlineMs,
    projectAutoPull: config.selfUpdate.projectAutoPull,
    snoozeMs: config.selfUpdate.snoozeMs,
    project: { root: config.repoRoot, remote: 'origin', branch: config.defaultBranch },
  });

  const filing = ticketFiler(config, sink);
  const upstream = opts.upstream ?? ghCliUpstreamIssues();

  const tickets = new TicketSweep({ store, source: connector, errors });

  const botPrs = new BotPrReader({ source: connector, authors: () => config.botPrs.authors, errors });

  return {
    closeOuts,
    unwatchedChildren,
    validationAsks,
    validationReady,
    burn,
    runway,
    schedules,
    updates,
    filing,
    upstream,
    tickets,
    botPrs,
    botPrRisks: new BotPrRiskDesk({
      store,
      source: connector,
      authors: () => config.botPrs.authors,
      schedule: () => config.botPrs.riskSchedule,
      errors,
    }),
    pool: buildPool(config, opts, base),
  };
}

function buildPool(
  config: Config,
  opts: BuildOptions,
  { store, now, errors, connector, lessonReading }: Foundation,
): PoolDesk | undefined {
  const fleetId = config.fleetId ?? '';
  const poolTransport =
    opts.poolTransport ??
    (config.integrations.pool === 'fake'
      ? undefined
      : buildPoolTransport(config.integrations, { store, config, now, errors }));
  const pool =
    poolTransport === undefined || fleetId === ''
      ? undefined
      : new PoolDesk({
          store,
          transport: poolTransport,
          fleetId,
          project: config.pool?.project ?? '',
          harnessVersion: harnessVersion(),
          harnessBuild: () => harnessBuild(),
          now,
          digestIntervalMs: config.pool?.digestIntervalMs ?? 60 * 60 * 1000,
          worldScope: worldScope(config.integrations, { store, config, now, errors }),
          lessons: { ...lessonReading, refUrl: (ref) => connector.resolveRefUrl(ref) },
          week: (at) => poolWeekOf(readInsightsPage(store, config, Date.parse(at), false)),
          errors,
        });
  return pool;
}
