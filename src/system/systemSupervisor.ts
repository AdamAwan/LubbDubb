import type { ErrorRecorder } from '../errorLog.js';
import { ProjectSkills } from '../skills/projectSkills.js';
import { isEnvironment } from '../supervisor/environment.js';
import type { Spawner } from '../agents/streamJsonSession.js';
import type { Config } from '../config/config.js';
import type { Harness } from '../harness.js';
import type { PromptTemplates } from '../dispatcher/promptTemplates.js';
import type { SupervisedDispatcher } from '../dispatcher/supervisedDispatcher.js';
import type { ProposalDesk } from '../proposals/proposalDesk.js';
import { replanPlan } from '../plans/replan.js';
import type { EscalationInbox } from '../escalation/escalationInbox.js';
import type { Listener } from '../listen/listener.js';
import {
  defaultSupervisorConfigDir,
  defaultSupervisorSocketPath,
  SupervisorChannel,
} from '../mcp/supervisorChannel.js';
import { wireOperatorAnswers } from '../supervisor/answers.js';
import { SupervisorAppErrors } from '../supervisor/appErrors.js';
import type { SupervisorBrain } from '../supervisor/brain.js';
import type { SupervisorDeps } from '../supervisor/deps.js';
import { SupervisorEvents } from '../supervisor/events.js';
import { SupervisorFeed } from '../supervisor/feed.js';
import { FleetStallSource, isFleet } from '../supervisor/fleet.js';
import { FleetLook } from '../supervisor/fleetLook.js';
import type { UpstreamIssues } from '../tickets/upstream.js';
import { supervisorGoalView } from '../supervisor/goalView.js';
import { supervisorMenus } from '../supervisor/menus.js';
import { ClaudeSupervisorBrain } from '../supervisor/runner.js';
import { Autonomy } from '../autonomy/autonomy.js';
import { wireSupervisorSources as wireSources } from '../supervisor/sources.js';
import { LoginGate } from '../supervisor/loginGate.js';
import { SupervisorDesk } from '../supervisor/supervisorDesk.js';
import { StandingReadDesk } from '../supervisor/standingReads.js';
import { FeatureDesk } from '../supervisor/feature/featureDesk.js';
import { type FeatureOf, routedFeatureOf } from '../supervisor/feature/featureOf.js';
import { wireFeatureInbox } from '../supervisor/feature/featureInbox.js';
import { wireStoryChanges } from '../supervisor/feature/storyChanges.js';
import { BeforeAfterDesk } from '../supervisor/findings/checkDesk.js';
import { CountTripDesk } from '../supervisor/findings/tripDesk.js';
import { ModuleDesk } from '../supervisor/module/moduleDesk.js';
import { isModuleKey } from '../supervisor/module/moduleKey.js';
import { routedModuleOf } from '../supervisor/module/moduleOf.js';
import { toolNamesFor } from '../supervisor/tools.js';
import { sourcesFor, type SupervisorKind } from '../sources/sources.js';
import { ScriptLibrary } from '../sources/library.js';
import { SourceReads } from '../sources/reads.js';
import { NodeScriptRunner } from '../sources/scriptRunner.js';
import { ClaudeQuestionBrain, type QuestionBrain } from '../sources/questionBrain.js';
import { ReadQuestions } from '../supervisor/readQuestions.js';
import { type ShelfAgents, wireShelves, wireWaitingWorkers } from '../supervisor/shelves.js';
import { ClaudeSessionTranscripts, type SupervisorTranscripts } from '../supervisor/transcript.js';
import type { AgentRuntime, BuildOptions, Foundation } from './systemFoundation.js';
import type { EnvironmentDesks } from './systemDesks.js';
import type { FleetStallWatch } from '../fleetStall.js';

// → docs/spec/supervisor.md

export interface SupervisorParts {
  feed: SupervisorFeed;
  events: SupervisorEvents;
  deps: SupervisorDeps;
  desk: SupervisorDesk;
  /** Holds every model turn while the Claude login is refused. → docs/spec/supervisor.md#a-login-that-has-expired */
  login: LoginGate;
  featureOf: FeatureOf;
  /** Places goals under their features and passes on questions left too long. → docs/spec/feature-supervisor.md */
  features: FeatureDesk;
  /** Places features in their modules, keeps the weekly look, passes on questions left too long. → docs/spec/module-supervisor.md */
  modules: ModuleDesk;
  /** Tells a tripped count's owner, at most every half hour. → docs/spec/insights.md#who-counts-and-who-judges */
  trips: CountTripDesk;
  checks: BeforeAfterDesk;
  channel: SupervisorChannel;
  /** Runs the standing reads that are due. → docs/spec/source-reads.md#standing-reads */
  standingReads: StandingReadDesk;
  /** Where the cockpit reads a supervisor's saved conversation. → docs/spec/feed.md#the-transcript */
  transcripts: SupervisorTranscripts;
  /** The fleet supervisor's daily look, and the operator's look now. → docs/spec/fleet-supervisor.md#the-daily-look */
  fleetLook: FleetLook;
}

interface SupervisorWiring {
  fleet: { escalations: EscalationInbox; agents: ShelfAgents; proposals: Pick<ProposalDesk, 'reject'> };
  listener: Listener;
  channels: { prompts: PromptTemplates };
  runtime: Pick<AgentRuntime, 'spawner' | 'reapTree' | 'realTransport'>;
  envs: Pick<EnvironmentDesks, 'appErrorPayloads' | 'environmentObserver'>;
  bench: { upstream: Pick<UpstreamIssues, 'listOpen'> };
}

function scriptLibrary(config: Config, errors: ErrorRecorder): ScriptLibrary {
  return new ScriptLibrary(
    config.scriptsDir,
    config.repoRoot,
    () => config.sources.folder,
    (what) => errors.record({ source: 'cycle', message: `a source script could not be read: ${what}` }),
  );
}

export function buildSupervisor(
  config: Config,
  opts: Pick<
    BuildOptions,
    | 'supervisorBrain'
    | 'supervisorSpawner'
    | 'supervisorTranscripts'
    | 'scriptRunner'
    | 'questionBrain'
    | 'projectSkills'
  >,
  base: Pick<Foundation, 'store' | 'errors' | 'extensions' | 'discussions' | 'connector' | 'worktrees'>,
  wiring: SupervisorWiring,
): SupervisorParts {
  const { store, errors } = base;
  const feed = new SupervisorFeed(store);
  const events = new SupervisorEvents({ store, errors, config });
  const reads = new SourceReads({
    store,
    library: scriptLibrary(config, errors),
    scripts: opts.scriptRunner ?? new NodeScriptRunner(config.repoRoot),
    observer: wiring.envs.environmentObserver,
    environments: () => config.environments,
    discussions: base.discussions,
    now: () => deps.now(),
  });

  const deps: SupervisorDeps = {
    store,
    config,
    feed,
    events,
    autonomy: new Autonomy({ store, errors, events, reads, now: () => deps.now() }),

    now: () => new Date(),
    menu: supervisorMenus(store),

    triggerCycle: () => {},

    escalations: wiring.fleet.escalations,

    listener: wiring.listener,

    goalView: (goal) => supervisorGoalView({ store, environments: config.environments }, goal),

    agents: wiring.fleet.agents,

    appErrors: wiring.envs.appErrorPayloads,

    reads,

    questions: new ReadQuestions({
      store,
      reads,
      events,
      brain: opts.questionBrain ?? realQuestionBrain(config, wiring),
      errors,
    }),

    canSetIssueField: (field) => base.connector.canSetIssueField(field),

    slots: () => base.worktrees.reading(),
    skills: opts.projectSkills ?? new ProjectSkills(config.repoRoot),

    localQueue: () => {
      throw new Error('The local queue was read before buildSystem bound it.');
    },
    replan: (plan, fresh) => void replanPlan({ store, proposals: wiring.fleet.proposals }, plan, fresh),
  };

  const channel = new SupervisorChannel({
    socketPath: defaultSupervisorSocketPath(),
    configDir: defaultSupervisorConfigDir(),
    deps: () => deps,
    errors,
  });
  const brain =
    opts.supervisorBrain ?? realBrain(config, store, wiring, channel, supervisorSpawner(opts, wiring.runtime));
  const login = new LoginGate({ deps, errors });
  const desk = new SupervisorDesk({ deps, brain, errors, login });
  desk.start();

  const transcripts = opts.supervisorTranscripts ?? new ClaudeSessionTranscripts(config.repoRoot, errors);

  const featureOf = routedFeatureOf(config.supervisor.featureExtension, { host: base.extensions, errors });
  const features = new FeatureDesk({ deps, featureOf, errors });
  const moduleOf = routedModuleOf(config.supervisor.moduleExtension, { host: base.extensions, errors });
  const modules = new ModuleDesk({ deps, moduleOf, errors });
  const trips = new CountTripDesk({ deps, errors });
  const checks = new BeforeAfterDesk({ deps, errors });

  const standingReads = new StandingReadDesk(deps, errors);
  const fleetLook = new FleetLook({ deps, upstream: wiring.bench.upstream, errors });
  deps.questions.recover();

  const parts = { feed, events, deps, desk, login, features, modules, trips, checks, featureOf, channel, transcripts };
  return { ...parts, standingReads, fleetLook };
}

/** The supervisor passes in the reconcile phase that are not the timers. */
export function supervisorPulseDesks(
  supervisor: SupervisorParts,
  envs: Pick<EnvironmentDesks, 'appErrorPayloads'>,
  errors: Foundation['errors'],
): { supervisorAppErrors: SupervisorAppErrors; standingReads: StandingReadDesk } {
  return {
    supervisorAppErrors: new SupervisorAppErrors({ deps: supervisor.deps, current: envs.appErrorPayloads, errors }),
    standingReads: supervisor.standingReads,
  };
}

const refuseSupervisorSpawn: Spawner = (command) => {
  throw new Error(
    `refused to launch ${command} for a supervisor: a test or a faked transport must inject supervisorBrain, ` +
      'or name a supervisorSpawner',
  );
};

/** A real `claude` for a supervisor only where nothing is faked, outside a test runner, or when asked for by name. */
function supervisorSpawner(
  opts: Pick<BuildOptions, 'supervisorSpawner'>,
  runtime: Pick<AgentRuntime, 'spawner' | 'realTransport'>,
): Spawner {
  return launchableSpawner(opts, runtime) ?? refuseSupervisorSpawn;
}

/** The spawner a supervisor or priorities turn may launch a real `claude` with, or null where none may. */
export function launchableSpawner(
  opts: Pick<BuildOptions, 'supervisorSpawner'>,
  runtime: Pick<AgentRuntime, 'spawner' | 'realTransport'>,
): Spawner | null {
  if (opts.supervisorSpawner !== undefined) return opts.supervisorSpawner;
  if (!runtime.realTransport || process.env.NODE_TEST_CONTEXT !== undefined) return null;
  return runtime.spawner;
}

/** The reading turn a source question is asked in, on the signals model. → docs/spec/source-reads.md#questions */
function realQuestionBrain(config: Config, wiring: SupervisorWiring): QuestionBrain | null {
  const spawn = launchableSpawner({}, wiring.runtime);
  if (spawn === null) return null;
  return new ClaudeQuestionBrain({
    mcpConfigKey: 'sources.mcpConfig',
    command: config.claudeCommand,
    cwd: config.repoRoot,
    policy: () => ({ model: config.signals.model, effort: config.signals.effort, mcpConfig: '' }),
    systemPrompt: () => wiring.channels.prompts.render('read-question', {}),
    spawn,
    reap: wiring.runtime.reapTree,
  });
}

function realBrain(
  config: Config,
  store: Foundation['store'],
  wiring: SupervisorWiring,
  channel: SupervisorChannel,
  spawn: Spawner,
): SupervisorBrain {
  const kindOf = (goal: number): SupervisorKind => {
    if (isFleet(goal)) return 'fleet';
    if (isEnvironment(goal)) return 'environment';
    if (isModuleKey(goal)) return 'module';
    return store.features.isFeature(goal) ? 'feature' : 'goal';
  };
  const prompt = {
    fleet: 'fleet-supervisor',
    environment: 'environment-supervisor',
    feature: 'feature-supervisor',
    module: 'module-supervisor',
    goal: 'supervisor',
  } as const;
  return new ClaudeSupervisorBrain({
    command: config.claudeCommand,
    cwd: config.repoRoot,
    model: config.supervisor.model,
    effort: config.supervisor.effort,
    systemPrompt: (goal) => wiring.channels.prompts.render(prompt[kindOf(goal)], { skill: config.supervisor.skill }),
    toolNames: (goal) => toolNamesFor(goal, kindOf(goal) === 'feature'),
    sources: (goal) => sourcesFor(kindOf(goal), config.sources, config.repoRoot),
    channel,
    spawn,
    reap: wiring.runtime.reapTree,
  });
}

/** What only exists once the harness does: the local-cycle trigger, and the sources it emits. */
export function wireSupervisor(
  parts: SupervisorParts,
  base: Pick<Foundation, 'store' | 'errors' | 'discussions' | 'connector' | 'sink'>,
  late: {
    pulse: { localCycles: { request(): void }; fleetStall: Pick<FleetStallWatch, 'reading'> };
    harness: Harness;
    agents: Parameters<typeof wireSources>[2];
    fleet: { escalations: EscalationInbox; supervised: SupervisedDispatcher };
  },
): void {
  parts.deps.triggerCycle = () => late.pulse.localCycles.request();
  const stall = new FleetStallSource({ deps: parts.deps, stall: late.pulse.fleetStall, errors: base.errors });
  late.harness.on('cycle:end', () => stall.run());
  late.harness.on('cycle:end', () => {
    parts.features.run();
    parts.modules.run();
    parts.trips.run();
    parts.checks.run();
    parts.fleetLook.run();
  });
  wireFeatureInbox(base.discussions, { deps: parts.deps, featureOf: parts.featureOf, errors: base.errors });
  wireStoryChanges({
    store: base.store,
    escalations: late.fleet.escalations,
    events: parts.events,
    errors: base.errors,
    writer: {
      canSetIssueField: (field) => base.connector.canSetIssueField(field),
      setIssueField: (input) => base.connector.setIssueField(input),
      upsertIssueComment: (input) => base.sink.upsertIssueComment(input),
    },
  });
  wireOperatorAnswers({ store: base.store, config: parts.deps.config, events: parts.events }, late.fleet.escalations);
  late.fleet.supervised.connect(late.harness, parts.events);
  wireSources(
    { store: base.store, config: parts.deps.config, events: parts.events, errors: base.errors },
    late.harness,
    late.agents,
  );
  wireShelves(base.store, late.fleet.escalations, base.errors);
  wireWaitingWorkers(
    {
      store: base.store,
      escalations: late.fleet.escalations,
      agents: parts.deps.agents,
      events: parts.events,
      errors: base.errors,
      minutes: () => parts.deps.config.supervisor.shelveAfterMinutes,
      upcoming: () => late.harness.upcoming?.items ?? null,
      now: () => parts.deps.now(),
    },
    late.harness,
  );
}
