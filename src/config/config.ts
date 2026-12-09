import { readFileSync, existsSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import type { IntegrationSelection } from '../integrations/integration.js';
import { DEFAULT_CONTAINER_TYPES, DEFAULT_PARENTED_TYPES } from '../issueRelations.js';
import { DEFAULT_PLANNING, type PlanningPolicy } from '../plans/planning.js';
import { DEFAULT_BURN, validateBurnPolicy, type BurnPolicy } from '../insights/spendBurn.js';
import { DEFAULT_RUNWAY, validateRunwayPolicy, type RunwayPolicy } from '../supply/runway.js';
import type { TrackerSlot } from '../sink/actionSink.js';
import { validateTrackerFields } from '../integrations/azure/trackerFields.js';
import type { SelfUpdatePolicy } from '../selfUpdate/upgradePlan.js';
import { DEFAULT_VALIDATION, type ValidationPolicy } from '../validation/policy.js';
import { DEFAULT_PR_REVIEW, type PrReviewPolicy } from '../review/policy.js';
import { DEFAULT_BOT_PRS, type BotPrPolicy } from '../botPrs/policy.js';
import { DEFAULT_LOCAL_RUN, type LocalRunPolicy } from '../localRun/policy.js';
import { DEFAULT_LOCAL_QUEUE, type LocalQueuePolicy } from '../localQueue/policy.js';
import { DEFAULT_LOCAL_VALIDATION, type LocalValidationPolicy } from '../validation/local/policy.js';
import { DEFAULT_LESSONS, type LessonPolicy } from '../lessons/policy.js';
import { DEFAULT_INSIGHTS, type InsightsPolicy } from '../insights/policy.js';
import { validateCiPolicy, type CiPolicy } from '../ci/ciPolicy.js';
import { validatePolicyCheckModes, type PolicyCheckModes } from '../integrations/azure/policyKinds.js';
import { validateAgentModels, type AgentModels } from '../agents/modelPolicy.js';
import { DEFAULT_FILING_TYPES } from '../tickets/ticketTypes.js';
import { DEFAULT_MCP_ARGS_RETENTION_DAYS } from '../store/mcpCalls.js';
import type { PetPolicy } from '../pets/keeper.js';
import { DEFAULT_LISTEN, type ListenPolicy } from '../listen/policy.js';
import { validateEnvironments, validateOperatorTenants, type EnvironmentConfig } from '../environments/policy.js';
import { DEFAULT_READ_LANES } from '../world/readPlan.js';
import type { IssueSequencing } from '../sequence/readiness.js';
import { DEFAULT_SEQUENCE_MAX_CHILDREN } from '../sequence/sequence.js';
import { DEFAULT_SUPERVISOR, type SupervisorPolicy } from '../supervisor/policy.js';
import { DEFAULT_PRIORITIES, type PrioritiesPolicy } from '../priorities/policy.js';
import { DEFAULT_STANDUP, type StandupPolicy } from '../standup/policy.js';
import { DEFAULT_SIGNALS, type SignalsPolicy } from '../signals/policy.js';
import { DEFAULT_SOURCES, type SourcesPolicy } from '../sources/sources.js';
import { DEFAULT_INBOX, type InboxPolicy, type InboxTeamsConfig } from '../inbox/policy.js';
import { envLayer, readFileLayer } from './configLayers.js';
import {
  validateAppErrors,
  validateExtensions,
  validateFleetStall,
  validateLessons,
  validatePool,
  validateReview,
  validateTurnPolicies,
  validateWorkItemStates,
} from './configChecks.js';

// → docs/spec/02-configuration.md

export interface Config {
  supervisor: SupervisorPolicy;
  priorities: PrioritiesPolicy;
  standup: StandupPolicy;
  signals: SignalsPolicy;
  sources: SourcesPolicy;
  /** The inbox's sorting turn. → docs/spec/16-inbox.md#sorting-a-drop */
  inbox: InboxPolicy;
  heartbeatIntervalMs: number;
  idleHeartbeatIntervalMs: number;
  hotReadMaxAgeMs: number;
  coldReadMaxAgeMs: number;
  maxConcurrentAgents: number;
  startPaused: boolean;
  sendPrRepliesWithoutApproval: boolean;
  whitelistedApprovals: WhitelistRule[];
  reviewAreas: ReviewAreaRule[];
  userId?: string;
  ownWorkOnly: boolean;
  integrations: IntegrationSelection;
  fleetId?: string;
  pool?: PoolConfig;
  github?: GitHubConfig;
  azureDevOps?: AzureDevOpsConfig;
  labelPrefix: string;
  issuePriorityLabels: Record<string, number>;
  issueDefaultPriority: number;
  issueSequencing: IssueSequencing;
  issueSequenceMaxChildren: number;
  issueStateColours: Record<string, string>;
  issueBoardStates: string[];
  issuePickupStates?: string[];
  issueInReviewState?: string;
  issueInProgressState?: string;
  issueCompletedState?: string;
  issueNotPlannedState?: string;
  issueContainerTypes: string[];
  issueParentedTypes: string[];
  issueFilingTypes: string[];
  issueBugType?: string;
  planning: PlanningPolicy;
  featureBoard: boolean;
  spendBurn: BurnPolicy;
  runway: RunwayPolicy;
  pets: PetPolicy;
  /** The listen loop's sending by itself. → docs/spec/44-needs-you.md#sending-by-itself */
  listen: ListenPolicy;
  /**
   * Use every agent draft as if the operator had pressed
   * **Use the agent's** at the open. Off by default.
   * → docs/spec/07-pull-requests.md#the-agents-draft
   */
  autoUseAgentDescriptions: boolean;
  selfUpdate: SelfUpdatePolicy;
  validation: ValidationPolicy;
  review: PrReviewPolicy;
  botPrs: BotPrPolicy;
  localRun: LocalRunPolicy;
  localValidation: LocalValidationPolicy;
  /** → docs/spec/37-the-local-queue.md#configuration */
  localQueue: LocalQueuePolicy;
  lessons: LessonPolicy;
  insights: InsightsPolicy;
  closedPrWindowMs: number;
  closedPrCatchUpMs: number;
  environments: EnvironmentConfig[];
  environmentProbeIntervalMs: number;
  environmentHealthIntervalMs: number;
  watchIntervalMs: number;
  appErrorIntervalMs: number;
  appErrorMinCount: number;
  appErrorIgnore: string[];
  /** Moved, unlinked error groups automatic triage may hand an agent each UTC day; 0 turns it off. */
  appErrorTriagePerDay: number;
  remoteValidation: RemoteValidationPolicy;
  ci: CiPolicy;
  upNextOverrideTtlMs: number;
  /** Consecutive cycles with work above the cut-line, room under the cap and nothing started before the fleet reads as stalled; 0 turns it off. */
  fleetStallCycles: number;
  agentPermissionMode: string;
  agentModels?: AgentModels;
  agentAllowedTools: string[];
  agentStallNudges: number;
  agentStallParkMs: number;
  agentStallExtendMs: number;
  agentSilenceParkMs: number;
  agentResumeAttempts: number;
  mcpArgsRetentionDays: number;
  historyRetentionDays: number;
  decisionRetentionDays: number;
  recordingRetentionDays: number;
  claudeCommand: string;
  claudeArgs: string[];
  docsFolderPrefix?: string | string[];
  promptTemplatesDir: string;
  extensions: string[];
  worktreeRoot: string;
  prewarmWorktrees: boolean;
  deskRoot: string;
  attachmentRoot: string;
  validationRoot: string;
  /** Where supervisors' own scripts are kept. → docs/spec/26-source-reads.md#scripts */
  scriptsDir: string;
  localRunRoot: string;
  discussionsDir?: string;
  /** Teams as an inbox source, read through an MCP server. → docs/spec/16-inbox.md#teams */
  inboxTeams?: InboxTeamsConfig;
  repoRoot: string;
  defaultBranch: string;
  dbPath: string;
  port: number;
  host: string;
  auth: AuthConfig;
}

interface RemoteValidationPolicy {
  /**
   * The kill for `ensureTenant` and `reseed`, commands or extension slots. Its own default because 30 seconds kills every tenant
   * command this design has, always.
   */
  tenantTimeoutMs: number;
  /**
   * How long a one-off script's source is kept past the goal's delivery. A one-off that survives its
   * goal is an unreviewed test nobody maintains and nobody can attribute, failing mysteriously
   * against a product that moved on — a second suite grown by accident. Thirty days, and the sweep
   * that applies it names what it removed.
   * → docs/spec/36-remote-validation.md#the-one-off-script
   */
  scriptGraceMs: number;
  /**
   * The absolute URL this harness is reachable at from wherever its tickets are read, used for the
   * one thing that leaves the machine: the link on a posted capture. Null — the default — posts the
   * comment without one, because the harness does not otherwise know its own address and the only
   * one it can name is a loopback, which in a ticket is a dead end dressed as a link.
   * → docs/spec/36-remote-validation.md#posting-the-screen-to-the-ticket
   */
  captureLinkBase: string | null;
  /**
   * The operator's own tenant per environment, answering where the environment declares `tenantEnv`.
   * Operator layer only: the project file refuses it.
   * → docs/spec/36-remote-validation.md#an-operators-own-tenant
   */
  tenants?: Readonly<Record<string, string>>;
}

const DEFAULT_REMOTE_VALIDATION: RemoteValidationPolicy = {
  tenantTimeoutMs: 60 * 60 * 1000,
  scriptGraceMs: 30 * 24 * 60 * 60 * 1000,
  captureLinkBase: null,
  tenants: {},
};

interface AuthConfig {
  enabled: boolean;
  tokenFile: string;
}

export interface GitHubConfig {
  owner: string;
  repo: string;
}

export interface AzureDevOpsConfig {
  organization: string;
  project: string;
  repository: string;
  filters?: {
    workItemTag?: string;
  };
  policyChecks?: PolicyCheckModes;
  fields?: Partial<Record<TrackerSlot, string>>;
}

interface PoolConfig {
  project?: string;
  remote?: string;
  branch?: string;
  path?: string;
  digestIntervalMs?: number;
}

export interface WhitelistRule {
  match: string;
  response: string;
}

export interface ReviewAreaRule {
  area: string;
  path: string;
}

const DEFAULTS: Config = {
  supervisor: DEFAULT_SUPERVISOR,
  priorities: DEFAULT_PRIORITIES,
  standup: DEFAULT_STANDUP,
  signals: DEFAULT_SIGNALS,
  sources: DEFAULT_SOURCES,
  inbox: DEFAULT_INBOX,
  heartbeatIntervalMs: 30 * 1000,
  idleHeartbeatIntervalMs: 5 * 60 * 1000,
  hotReadMaxAgeMs: DEFAULT_READ_LANES.hotMaxAgeMs,
  coldReadMaxAgeMs: DEFAULT_READ_LANES.coldMaxAgeMs,
  maxConcurrentAgents: 3,
  startPaused: false,
  sendPrRepliesWithoutApproval: true,
  whitelistedApprovals: [],
  reviewAreas: [
    { area: 'ui', path: '^web/src/' },
    { area: 'sql', path: '^src/store/' },
    { area: 'backend', path: '^src/(?!store/)' },
    { area: 'test', path: '\\.test\\.tsx?$' },
  ],
  ownWorkOnly: true,
  integrations: { sourceControl: 'fake', issues: 'fake', pool: 'fake' },
  pool: {},
  labelPrefix: 'lubbdubb',
  issuePriorityLabels: { 'priority:high': 3, 'priority:medium': 2, 'priority:low': 1 },
  issueDefaultPriority: 2,
  issueSequencing: 'full',
  issueSequenceMaxChildren: DEFAULT_SEQUENCE_MAX_CHILDREN,
  issueStateColours: {},
  issueBoardStates: [],
  issueContainerTypes: [...DEFAULT_CONTAINER_TYPES],
  issueParentedTypes: [...DEFAULT_PARENTED_TYPES],
  issueFilingTypes: [...DEFAULT_FILING_TYPES],
  planning: DEFAULT_PLANNING,
  featureBoard: true,
  spendBurn: DEFAULT_BURN,
  runway: DEFAULT_RUNWAY,
  pets: { enabled: true, visible: true },
  listen: DEFAULT_LISTEN,
  autoUseAgentDescriptions: false,
  selfUpdate: {
    enabled: true,
    remote: 'origin',
    branch: 'main',
    checkIntervalMs: 15 * 60 * 1000,
    autoUpdate: true,
    drainDeadlineMs: 2 * 60 * 60 * 1000,
    projectAutoPull: true,
    snoozeMs: 30 * 60 * 1000,
  },
  validation: DEFAULT_VALIDATION,
  review: DEFAULT_PR_REVIEW,
  botPrs: DEFAULT_BOT_PRS,
  localRun: DEFAULT_LOCAL_RUN,
  localValidation: DEFAULT_LOCAL_VALIDATION,
  localQueue: DEFAULT_LOCAL_QUEUE,
  lessons: DEFAULT_LESSONS,
  insights: DEFAULT_INSIGHTS,
  closedPrWindowMs: 6 * 60 * 60 * 1000,
  closedPrCatchUpMs: 7 * 24 * 60 * 60 * 1000,
  environments: [],
  environmentProbeIntervalMs: 5 * 60 * 1000,
  environmentHealthIntervalMs: 5 * 60 * 1000,
  watchIntervalMs: 30 * 60 * 1000,
  appErrorIntervalMs: 15 * 60 * 1000,
  appErrorMinCount: 2,
  appErrorIgnore: [],
  appErrorTriagePerDay: 20,
  remoteValidation: DEFAULT_REMOTE_VALIDATION,
  ci: { checks: [] },
  upNextOverrideTtlMs: 7 * 24 * 60 * 60 * 1000,
  fleetStallCycles: 10,
  agentPermissionMode: 'auto',
  agentAllowedTools: [
    'Bash(npm:*)',
    'Bash(npx:*)',
    'Bash(pnpm:*)',
    'Bash(yarn:*)',
    'Bash(node:*)',
    'Bash(git:*)',
    'Bash(gh:*)',
    'Read',
    'Glob',
    'Grep',
    'Skill',
    'WebFetch',
    'WebSearch',
  ],
  agentStallNudges: 2,
  agentStallParkMs: 300_000,
  agentStallExtendMs: 900_000,
  agentSilenceParkMs: 1_800_000,
  agentResumeAttempts: 3,
  mcpArgsRetentionDays: DEFAULT_MCP_ARGS_RETENTION_DAYS,
  historyRetentionDays: 90,
  decisionRetentionDays: 30,
  recordingRetentionDays: 14,
  claudeCommand: 'claude',
  claudeArgs: [],
  promptTemplatesDir: '.lubbdubb/prompts',
  extensions: [],
  worktreeRoot: '.lubbdubb/worktrees',
  prewarmWorktrees: true,
  deskRoot: '.lubbdubb/desk',
  attachmentRoot: '.lubbdubb/attachments',
  validationRoot: '.lubbdubb/validation',
  scriptsDir: '.lubbdubb/scripts',
  localRunRoot: '.lubbdubb/local-run',
  repoRoot: process.cwd(),
  defaultBranch: 'main',
  dbPath: '.lubbdubb/lubbdubb-v2.sqlite',
  port: 4300,
  host: '127.0.0.1',
  auth: { enabled: true, tokenFile: '.lubbdubb/cockpit-token' },
};

function resolveRootPaths(merged: Config): void {
  merged.repoRoot = resolve(process.cwd(), merged.repoRoot);

  merged.worktreeRoot = resolve(merged.repoRoot, merged.worktreeRoot);
  merged.deskRoot = resolve(merged.repoRoot, merged.deskRoot);
  merged.attachmentRoot = resolve(merged.repoRoot, merged.attachmentRoot);
  merged.validationRoot = resolve(merged.repoRoot, merged.validationRoot);
  merged.scriptsDir = resolve(merged.repoRoot, merged.scriptsDir);
  merged.localRunRoot = resolve(merged.repoRoot, merged.localRunRoot);
  if (merged.discussionsDir !== undefined && merged.discussionsDir.trim() !== '') {
    merged.discussionsDir = resolve(merged.repoRoot, merged.discussionsDir);
  } else delete merged.discussionsDir;

  const teamsMcp = merged.inboxTeams?.mcpConfig;
  if (teamsMcp !== undefined && teamsMcp.trim() !== '')
    merged.inboxTeams = { ...merged.inboxTeams, mcpConfig: resolve(merged.repoRoot, teamsMcp) };

  merged.promptTemplatesDir = resolve(merged.repoRoot, merged.promptTemplatesDir);
  merged.extensions = merged.extensions.map((path) => resolve(merged.repoRoot, path));
}

function mergeConfig(overrides: Partial<Config> = {}): Config {
  const merged = { ...DEFAULTS, ...overrides };
  resolveRootPaths(merged);
  merged.integrations = { ...DEFAULTS.integrations, ...overrides.integrations };
  merged.pool = { ...DEFAULTS.pool, ...overrides.pool };
  merged.planning = { ...DEFAULTS.planning, ...overrides.planning };
  merged.pets = { ...DEFAULTS.pets, ...overrides.pets };
  merged.listen = { ...DEFAULTS.listen, ...overrides.listen };
  merged.supervisor = { ...DEFAULTS.supervisor, ...overrides.supervisor };
  merged.priorities = { ...DEFAULTS.priorities, ...overrides.priorities };
  merged.standup = { ...DEFAULTS.standup, ...overrides.standup };
  merged.signals = { ...DEFAULTS.signals, ...overrides.signals };
  merged.sources = { ...DEFAULTS.sources, ...overrides.sources };
  merged.inbox = { ...DEFAULTS.inbox, ...overrides.inbox };
  merged.spendBurn = { ...DEFAULTS.spendBurn, ...overrides.spendBurn };
  merged.runway = { ...DEFAULTS.runway, ...overrides.runway };
  merged.selfUpdate = { ...DEFAULTS.selfUpdate, ...overrides.selfUpdate };
  merged.validation = { ...DEFAULTS.validation, ...overrides.validation };
  merged.review = { ...DEFAULTS.review, ...overrides.review };
  merged.botPrs = { ...DEFAULTS.botPrs, ...overrides.botPrs };
  merged.localRun = { ...DEFAULTS.localRun, ...overrides.localRun };
  merged.localValidation = { ...DEFAULTS.localValidation, ...overrides.localValidation };
  merged.localQueue = { ...DEFAULTS.localQueue, ...overrides.localQueue };
  merged.lessons = { ...DEFAULTS.lessons, ...overrides.lessons };
  merged.insights = { ...DEFAULTS.insights, ...overrides.insights };
  merged.remoteValidation = { ...DEFAULTS.remoteValidation, ...overrides.remoteValidation };
  merged.auth = { ...DEFAULTS.auth, ...overrides.auth };
  merged.ci = { checks: overrides.ci?.checks ?? DEFAULTS.ci.checks };
  merged.environments = overrides.environments ?? DEFAULTS.environments;
  return merged;
}

export function baselineConfig(project: Partial<Config> = {}): Config {
  return mergeConfig(project);
}

export function defaultConfig(): Config {
  return mergeConfig();
}

export const DEEP_MERGED_BLOCKS = [
  'integrations',
  'planning',
  'pets',
  'listen',
  'supervisor',
  'priorities',
  'standup',
  'signals',
  'sources',
  'inbox',
  'spendBurn',
  'runway',
  'selfUpdate',
  'validation',
  'review',
  'botPrs',
  'localRun',
  'localValidation',
  'localQueue',
  'lessons',
  'insights',
  'remoteValidation',
  'auth',
  'ci',
  'github',
  'azureDevOps',
  'pool',
  'inboxTeams',
] as const;

const DEEP_MERGED_SUBBLOCKS: Partial<Record<(typeof DEEP_MERGED_BLOCKS)[number], readonly string[]>> = {
  azureDevOps: ['filters', 'fields'],
};

function mergeLayers(lower: Partial<Config>, upper: Partial<Config>): Partial<Config> {
  const merged: Partial<Config> = { ...lower, ...upper };
  for (const key of DEEP_MERGED_BLOCKS) {
    if (lower[key] === undefined && upper[key] === undefined) continue;
    const block: Record<string, unknown> = { ...lower[key], ...upper[key] };
    for (const sub of DEEP_MERGED_SUBBLOCKS[key] ?? []) {
      const below = (lower[key] as Record<string, unknown> | undefined)?.[sub];
      const above = (upper[key] as Record<string, unknown> | undefined)?.[sub];
      if (below === undefined && above === undefined) continue;
      block[sub] = { ...(below as object), ...(above as object) };
    }
    (merged as Record<string, unknown>)[key] = block;
  }
  return merged;
}

export function loadDeploymentConfig(overrides: Partial<Config> = {}): Config {
  const filePath = configFilePath();
  const fromFile = existsSync(filePath) ? readFileLayer(readFileSync(filePath, 'utf8'), filePath) : {};
  return loadConfig(deploymentLayers(fromFile, overrides));
}

export function configFilePath(): string {
  return resolve(process.cwd(), 'lubbdubb.config.json');
}

export function projectConfigFilePath(repoRoot: string): string {
  return resolve(repoRoot, 'lubbdubb.project.json');
}

export function projectConfigLayer(filePath: string): Partial<Config> {
  if (!existsSync(filePath)) return {};
  const layer = readFileLayer(readFileSync(filePath, 'utf8'), filePath);
  if (Object.hasOwn(layer, 'repoRoot')) {
    throw new Error(
      `Refusing to start: ${filePath} sets "repoRoot", which a project config cannot set — ` +
        `this file was read because repoRoot had already resolved, so a value here could only describe the ` +
        `search that found it. Point the harness with lubbdubb.config.json or LUBBDUBB_REPO_ROOT instead, and delete the key.`,
    );
  }
  if (layer.remoteValidation !== undefined && Object.hasOwn(layer.remoteValidation, 'tenants')) {
    throw new Error(
      `Refusing to start: ${filePath} sets "remoteValidation.tenants", which names each operator's own tenant ` +
        `and so belongs to one person, not the project. Move it to lubbdubb.config.json — keep "validate.tenantEnv" ` +
        `on the environment here, which is what lets an operator name one.`,
    );
  }
  return layer;
}

function deploymentLayers(fromFile: Partial<Config>, overrides: Partial<Config>): Partial<Config> {
  const operator = mergeLayers(mergeLayers(fromFile, envLayer()), overrides);
  const repoRoot = resolve(process.cwd(), operator.repoRoot ?? DEFAULTS.repoRoot);
  return mergeLayers(projectConfigLayer(projectConfigFilePath(repoRoot)), operator);
}

export function loadConfigFromText(text: string, filePath = configFilePath()): Config {
  return loadConfig(deploymentLayers(readFileLayer(text, filePath), {}));
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const merged = mergeConfig(overrides);

  validateTurnPolicies(merged);

  validateCiPolicy(merged.ci);

  if (merged.azureDevOps?.policyChecks) validatePolicyCheckModes(merged.azureDevOps.policyChecks);
  if (merged.azureDevOps?.fields) validateTrackerFields(merged.azureDevOps.fields);

  validateAgentModels(merged.agentModels);

  validateBurnPolicy(merged.spendBurn);

  validateRunwayPolicy(merged.runway);

  validateEnvironments(merged.environments);

  validateAppErrors(merged);
  validateFleetStall(merged);
  validateLessons(merged);

  validateOperatorTenants(merged.remoteValidation.tenants, merged.environments);

  validateWorkItemStates(merged);

  if (merged.host !== '127.0.0.1' && merged.host !== 'localhost' && merged.host !== '::1' && !merged.auth.enabled) {
    throw new Error(
      `Refusing to start: host "${merged.host}" is reachable off this machine and auth.enabled is false. ` +
        `The cockpit can queue jobs, which spawn agents with write access to your repo. ` +
        `Either bind 127.0.0.1 (the default) or leave auth on.`,
    );
  }

  if (pathsOverlap(merged.worktreeRoot, merged.localRunRoot)) {
    throw new Error(
      `Refusing to start: localRunRoot (${merged.localRunRoot}) overlaps worktreeRoot (${merged.worktreeRoot}). ` +
        `The pool counts every registered worktree under its root whatever the directory is called, so the local ` +
        `run's checkout would be leased to an agent and wiped. Point localRunRoot somewhere outside the pool.`,
    );
  }

  validatePool(merged);
  validateReview(merged);
  validateExtensions(merged);

  merged.claudeArgs = merged.claudeArgs.map((arg) => {
    if (isAbsolute(arg)) return arg;
    const candidate = resolve(process.cwd(), arg);
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      /* not a file — leave the arg untouched */
    }
    return arg;
  });
  return merged;
}

function pathsOverlap(a: string, b: string): boolean {
  if (a === b) return true;
  const inside = (root: string, path: string): boolean => {
    const rel = relative(root, path);
    return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
  };
  return inside(a, b) || inside(b, a);
}
