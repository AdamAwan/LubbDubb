import { DEPLOYMENT_FIELDS } from '../../src/config/configFieldsDeployment.js';
import { FLEET_FIELDS } from '../../src/config/configFieldsFleet.js';
import { POLICY_FIELDS } from '../../src/config/configFieldsPolicy.js';
import { SUPERVISOR_FIELDS } from '../../src/config/configFieldsSupervisor.js';
import { TRACKER_FIELDS } from '../../src/config/configFieldsTracker.js';
import { ISSUE_PROMPTS } from '../../src/dispatcher/issuePrompts.js';
import { PULL_REQUEST_PROMPTS } from '../../src/dispatcher/pullRequestPrompts.js';
import { SUPERVISOR_PROMPTS } from '../../src/dispatcher/supervisorPrompts.js';
import { TICKET_PROMPTS } from '../../src/dispatcher/ticketPrompts.js';
import { VALIDATION_PROMPTS } from '../../src/dispatcher/validationPrompts.js';
import { INBOX_PROMPTS } from '../../src/inbox/prompt.js';
import { issueOriginRef } from '../../src/issueOrigins.js';
import { DESKTOP_TOOL_NAMES } from '../../src/mcp/names.js';
import { PET_CATALOGUE } from '../../src/pets/compendium.js';
import { PRIORITIES_PROMPTS } from '../../src/priorities/prompt.js';
import { SIGNALS_PROMPTS } from '../../src/signals/prompt.js';
import { STANDUP_PROMPTS } from '../../src/standup/prompt.js';
import type {
  CiPolicyPayload,
  FeatureBoardPayload,
  FeatureChildRow,
  FeatureChildStanding,
  FeatureCounts,
  FeatureRollup,
  McpChannelPayload,
  PetCatalogue,
  PluginStatusPayload,
  PromptsPayload,
  RunningConfigEntry,
  RunningConfigGroup,
  RunningConfigPayload,
  SetupPayload,
} from '../../src/wire.js';
import type { DemoRoutes } from './demoRoutes.js';
import { checkoutSummary } from './demo/features.js';

const REPO = '/Users/you/code/inkwell-books';
const CONFIG_FILE = `${REPO}/lubbdubb.config.json`;
const PROJECT_FILE = `${REPO}/lubbdubb.project.json`;
const CREDENTIAL = '/Users/you/.lubbdubb/desktop.json';
const PLUGIN_VERSION = '1.0.0-9c1d4a2f';
const PLUGIN_SKILLS = [
  'ask',
  'check',
  'clarify',
  'describe',
  'discuss',
  'extension',
  'feature',
  'file',
  'fleet',
  'listen',
  'next',
  'order',
  'plan',
  'pr',
  'run',
];

const minutesAgo = (now: number, mins: number): string => new Date(now - mins * 60_000).toISOString();

type ChildSeed = Omit<FeatureChildRow, 'changedAt'> & { mins: number };

function child(now: number, seed: ChildSeed): FeatureChildRow {
  const { mins, ...row } = seed;
  return { ...row, changedAt: minutesAgo(now, mins) };
}

function counts(children: readonly FeatureChildRow[]): FeatureCounts {
  const tally = (standing: FeatureChildStanding): number => children.filter((c) => c.standing === standing).length;
  return {
    delivered: tally('delivered'),
    inFlight: tally('inFlight'),
    queued: tally('queued'),
    fellShort: tally('fellShort'),
    settled: tally('settled'),
    unwatched: tally('unwatched'),
    total: children.length,
  };
}

function cost(children: readonly FeatureChildRow[]): number | null {
  const spent = children.flatMap((c) => (c.costUsd === null ? [] : [c.costUsd]));
  return spent.length === 0 ? null : Math.round(spent.reduce((a, b) => a + b, 0) * 100) / 100;
}

function standingKey(children: readonly FeatureChildRow[]): string {
  return children.map((c) => `${c.number}:${c.standing}`).join(',');
}

function finding(now: number): FeatureRollup {
  const children = [
    child(now, {
      number: 331,
      title: 'Suggest titles as the customer types',
      issueType: 'User Story',
      standing: 'delivered',
      outcome: 'Suggestions appear after two letters and match title, author and series.',
      workItemState: 'Closed',
      costUsd: 3.84,
      mins: 5_760,
    }),
    child(now, {
      number: 388,
      title: 'Search by author as well as title',
      issueType: 'User Story',
      standing: 'inFlight',
      outcome: null,
      workItemState: 'Active',
      costUsd: null,
      mins: 140,
    }),
    child(now, {
      number: 332,
      title: 'Filter search results by format and price',
      issueType: 'User Story',
      standing: 'queued',
      outcome: null,
      workItemState: 'Active',
      costUsd: null,
      mins: 900,
    }),
    child(now, {
      number: 333,
      title: 'Let customers save books for later',
      issueType: 'User Story',
      standing: 'inFlight',
      outcome: null,
      workItemState: 'Active',
      costUsd: null,
      mins: 35,
    }),
  ];
  return {
    number: 300,
    title: 'Finding a book',
    slot: 2,
    state: 'open',
    workItemState: 'Active',
    issueType: 'Feature',
    counts: counts(children),
    briefing: {
      working: [
        { number: 388, title: 'Search by author as well as title', since: minutesAgo(now, 140) },
        { number: 333, title: 'Let customers save books for later', since: minutesAgo(now, 35) },
      ],
      workingTotal: 2,
      delivered: [
        {
          number: 331,
          title: 'Suggest titles as the customer types',
          summary: 'Suggestions appear after two letters and match title, author and series.',
          by: 'assessor',
          at: minutesAgo(now, 5_760),
        },
      ],
      deliveredTotal: 1,
      blocking: [
        {
          number: 333,
          title: 'Let customers save books for later',
          kind: 'question',
          summary: 'The 3-part plan is waiting for your approval.',
          since: minutesAgo(now, 35),
        },
        {
          number: 388,
          title: 'Search by author as well as title',
          kind: 'question',
          summary: 'Should an author search match a translator or an illustrator, or only the credited author?',
          since: minutesAgo(now, 140),
        },
      ],
      blockingTotal: 2,
    },
    children,
    costUsd: cost(children),
    reach: [
      { environment: 'staging', status: 'partial', goals: 1, total: 4 },
      { environment: 'prod', status: 'partial', goals: 1, total: 4 },
      { environment: 'preview', status: 'unknown', goals: 0, total: 4 },
    ],
    summary: null,
    sequence: null,
    lastLandingAt: minutesAgo(now, 5_800),
    landings: [{ goal: 331, prNumber: 401, at: minutesAgo(now, 5_800) }],
    standingKey: standingKey(children),
    summaryHeld: false,
    paused: null,
    priority: null,
  };
}

function checkout(now: number): FeatureRollup {
  const children = [
    child(now, {
      number: 390,
      title: 'Move checkout to the new payment provider',
      issueType: null,
      standing: 'inFlight',
      outcome: null,
      workItemState: null,
      costUsd: 19.16,
      mins: 12,
    }),
    child(now, {
      number: 376,
      title: 'Apply discount codes at checkout',
      issueType: null,
      standing: 'inFlight',
      outcome: null,
      workItemState: null,
      costUsd: null,
      mins: 70,
    }),
    child(now, {
      number: 382,
      title: 'Let a customer cancel an order before it is dispatched',
      issueType: null,
      standing: 'fellShort',
      outcome: 'Nothing in the shop knows when an order stops being cancellable.',
      workItemState: null,
      costUsd: 4.38,
      mins: 4,
    }),
    child(now, {
      number: 359,
      title: 'Send order confirmations through the new email provider',
      issueType: null,
      standing: 'inFlight',
      outcome: null,
      workItemState: null,
      costUsd: 7.36,
      mins: 50,
    }),
  ];
  return {
    number: 350,
    title: 'Checkout and payments',
    slot: 0,
    state: 'open',
    workItemState: 'Active',
    issueType: 'Feature',
    counts: counts(children),
    briefing: {
      working: [
        { number: 390, title: 'Move checkout to the new payment provider', since: minutesAgo(now, 180) },
        { number: 376, title: 'Apply discount codes at checkout', since: minutesAgo(now, 70) },
      ],
      workingTotal: 2,
      delivered: [],
      deliveredTotal: 0,
      blocking: [
        {
          number: 382,
          title: 'Let a customer cancel an order before it is dispatched',
          kind: 'fellShort',
          summary:
            'A Cancel button is on the order page and it works — but nothing in the shop knows when an order is still cancellable.',
          since: minutesAgo(now, 4),
        },
        {
          number: 359,
          title: 'Send order confirmations through the new email provider',
          kind: 'question',
          summary: '3 failed attempts — escalated to a human.',
          since: minutesAgo(now, 50),
        },
      ],
      blockingTotal: 2,
    },
    children,
    costUsd: cost(children),
    reach: [
      { environment: 'staging', status: 'absent', goals: 0, total: 4 },
      { environment: 'prod', status: 'absent', goals: 0, total: 4 },
      { environment: 'preview', status: 'unknown', goals: 0, total: 4 },
    ],
    summary: checkoutSummary(now),
    sequence: null,
    lastLandingAt: null,
    landings: [],
    standingKey: standingKey(children),
    summaryHeld: false,
    paused: null,
    priority: null,
  };
}

function operations(now: number): FeatureRollup {
  const children = [
    child(now, {
      number: 368,
      title: 'Import the distributor’s nightly stock feed',
      issueType: null,
      standing: 'inFlight',
      outcome: null,
      workItemState: null,
      costUsd: 0.27,
      mins: 8,
    }),
    child(now, {
      number: 396,
      title: 'Rebuild the admin console header',
      issueType: null,
      standing: 'inFlight',
      outcome: null,
      workItemState: null,
      costUsd: 1.12,
      mins: 40,
    }),
    child(now, {
      number: 364,
      title: 'Order the homepage shelves by last week’s sales',
      issueType: null,
      standing: 'delivered',
      outcome: 'PR #410 landed the shelf ranking and the nightly sales rollup it reads.',
      workItemState: null,
      costUsd: 6.14,
      mins: 95,
    }),
    child(now, {
      number: 395,
      title: 'Every refund writes a ledger entry',
      issueType: null,
      standing: 'delivered',
      outcome: 'All four parts merged; every refund writes its ledger entry in the same transaction.',
      workItemState: null,
      costUsd: 9.42,
      mins: 200,
    }),
  ];
  const landings = [
    { goal: 364, prNumber: 410, at: minutesAgo(now, 110) },
    { goal: 395, prNumber: 422, at: minutesAgo(now, 230) },
    { goal: 395, prNumber: 421, at: minutesAgo(now, 300) },
    { goal: 395, prNumber: 420, at: minutesAgo(now, 380) },
    { goal: 395, prNumber: 419, at: minutesAgo(now, 460) },
  ];
  return {
    number: 360,
    title: 'Running the shop',
    slot: 1,
    state: 'open',
    workItemState: 'Active',
    issueType: 'Feature',
    counts: counts(children),
    briefing: {
      working: [
        { number: 368, title: 'Import the distributor’s nightly stock feed', since: minutesAgo(now, 8) },
        { number: 396, title: 'Rebuild the admin console header', since: minutesAgo(now, 40) },
      ],
      workingTotal: 2,
      delivered: [
        {
          number: 364,
          title: 'Order the homepage shelves by last week’s sales',
          summary: 'PR #410 landed the shelf ranking and the nightly sales rollup it reads.',
          by: 'assessor',
          at: minutesAgo(now, 95),
        },
        {
          number: 395,
          title: 'Every refund writes a ledger entry',
          summary:
            'All four parts merged. A refund writes its ledger entry in the same transaction, and a refund that fails at the provider writes none.',
          by: 'assessor',
          at: minutesAgo(now, 200),
        },
      ],
      deliveredTotal: 2,
      blocking: [],
      blockingTotal: 0,
    },
    children,
    costUsd: cost(children),
    reach: [
      { environment: 'staging', status: 'partial', goals: 2, total: 4 },
      { environment: 'prod', status: 'partial', goals: 0, total: 4 },
      { environment: 'preview', status: 'unknown', goals: 0, total: 4 },
    ],
    summary: null,
    sequence: null,
    lastLandingAt: minutesAgo(now, 110),
    landings,
    standingKey: standingKey(children),
    summaryHeld: false,
    paused: null,
    priority: null,
  };
}

function orphans(now: number): FeatureBoardPayload['orphans'] {
  const children = [
    child(now, {
      number: 341,
      title: 'The book page shows the first edition’s cover for a reissue',
      issueType: 'Bug',
      standing: 'queued',
      outcome: null,
      workItemState: 'Active',
      costUsd: null,
      mins: 300,
    }),
    child(now, {
      number: 345,
      title: 'The stock sync drops its claim when the shop restarts mid-run',
      issueType: null,
      standing: 'inFlight',
      outcome: null,
      workItemState: null,
      costUsd: 3.08,
      mins: 25,
    }),
    child(now, {
      number: 398,
      title: 'Halve the book page’s image weight',
      issueType: null,
      standing: 'delivered',
      outcome: 'Book page images are served as AVIF at the size they are drawn.',
      workItemState: null,
      costUsd: 2.61,
      mins: 90,
    }),
  ];
  return {
    counts: counts(children),
    briefing: {
      working: [
        {
          number: 345,
          title: 'The stock sync drops its claim when the shop restarts mid-run',
          since: minutesAgo(now, 25),
        },
      ],
      workingTotal: 1,
      delivered: [
        {
          number: 398,
          title: 'Halve the book page’s image weight',
          summary: 'Book page images are served as AVIF at the size they are drawn.',
          by: 'assessor',
          at: minutesAgo(now, 90),
        },
      ],
      deliveredTotal: 1,
      blocking: [],
      blockingTotal: 0,
    },
    children,
    costUsd: cost(children),
    lastLandingAt: minutesAgo(now, 100),
    landings: [{ goal: 398, prNumber: 418, at: minutesAgo(now, 100) }],
  };
}

function featureBoard(now: number): FeatureBoardPayload {
  const features = [checkout(now), operations(now), finding(now)];
  const rest = orphans(now);
  const numbers = [
    ...features.flatMap((f) => [f.number, ...f.children.map((c) => c.number)]),
    ...(rest?.children ?? []).map((c) => c.number),
  ];
  const refUrls: Record<string, string> = {};
  for (const number of numbers) {
    refUrls[issueOriginRef('root', number)] = `https://github.com/example/inkwell-books/issues/${number}`;
  }
  return {
    features,
    orphans: rest,
    unresolved: 0,
    environments: ['staging', 'prod', 'preview'],
    backfilling: false,
    refUrls,
  };
}

const FIELDS = [...SUPERVISOR_FIELDS, ...FLEET_FIELDS, ...TRACKER_FIELDS, ...POLICY_FIELDS, ...DEPLOYMENT_FIELDS];

const LIVE = new Set([
  'maxConcurrentAgents',
  'sendPrRepliesWithoutApproval',
  'issueStateColours',
  'issueBoardStates',
  'localRun.instruction',
  'localRun.stopInstruction',
  'localRun.resumeInstruction',
  'localRun.refreshInstruction',
  'localRun.url',
  'localValidation.auto',
  'localValidation.instruction',
  'localValidation.setup',
  'localValidation.browser',
  'featureBoard',
  'pets.visible',
  'ci.checks',
]);

const ENVIRONMENTS = [
  {
    name: 'staging',
    opens: ['validate', 'close_out'],
    watch: {
      sources: [
        { name: 'logs', language: 'kql' },
        { name: 'sql', language: 'sql', runBy: 'operator' },
      ],
    },
  },
  { name: 'prod', opens: ['close_out'] },
  { name: 'preview', opens: [] },
];

const CI_CHECKS = [
  { match: '^build$', onFailure: 'dispatch' },
  { match: '^test', states: ['failing', 'pending'], onFailure: 'dispatch', urgent: true },
  { match: '^lighthouse', onFailure: 'ignore' },
];

type Seed = [path: string, value: unknown, isDefault: boolean, fromProject?: true];

const GROUPS: readonly { title: string; seeds: readonly Seed[] }[] = [
  {
    title: 'Supervisor',
    seeds: [
      ['supervisor.model', 'haiku', true],
      ['supervisor.effort', 'medium', true],
      ['supervisor.maxWakes', 2, true],
      ['supervisor.wakesPerHour', 12, true],
      ['supervisor.skill', 'lubbdubb-supervisor', true],
      ['supervisor.fleet', true, true],
      ['priorities.enabled', true, true],
      ['standup.enabled', true, true],
      ['standup.time', '09:15', false],
      ['signals.enabled', true, true],
    ],
  },
  {
    title: 'Dispatch',
    seeds: [
      ['heartbeatIntervalMs', 15_000, false],
      ['idleHeartbeatIntervalMs', 300_000, true],
      ['maxConcurrentAgents', 5, false],
      ['startPaused', false, true],
      ['sendPrRepliesWithoutApproval', true, true],
      ['closedPrWindowMs', 21_600_000, true],
      ['fleetStallCycles', 10, true],
      ['prewarmWorktrees', true, true],
    ],
  },
  {
    title: 'Agents',
    seeds: [
      ['agentPermissionMode', 'auto', true],
      ['agentStallNudges', 2, true],
      ['agentStallParkMs', 300_000, true],
      ['agentSilenceParkMs', 1_800_000, true],
      ['agentResumeAttempts', 3, true],
      ['historyRetentionDays', 90, true],
      ['decisionRetentionDays', 30, true],
      ['recordingRetentionDays', 14, true],
      ['claudeCommand', 'claude', true],
      ['claudeArgs', [], true],
    ],
  },
  {
    title: 'Integrations',
    seeds: [
      ['integrations.sourceControl', 'github', false],
      ['integrations.issues', 'github', false],
      ['integrations.pool', 'fake', true],
      ['userId', 'you', false],
      ['ownWorkOnly', true, true],
      ['github.owner', 'example', false, true],
      ['github.repo', 'inkwell-books', false, true],
      ['labelPrefix', 'lubbdubb', true],
      ['issuePriorityLabels', { 'priority:high': 3, 'priority:medium': 2, 'priority:low': 1 }, true],
      ['issueStateColours', { New: '#8a93a0', Ready: '#7fb3ff', Active: '#63d297', Closed: '#666b73' }, false, true],
      ['issueBoardStates', ['New', 'Ready', 'Active', 'Closed'], false, true],
      ['issuePickupStates', ['Ready', 'Active'], false, true],
      ['issueInProgressState', 'Active', false, true],
      ['issueCompletedState', 'Closed', false, true],
      ['issueContainerTypes', ['Feature', 'Epic'], true],
    ],
  },
  {
    title: 'Features',
    seeds: [
      ['featureBoard', true, true],
      ['planning.maxConcurrentPartsPerIssue', 2, true],
      ['planning.gitFetchIntervalMs', 60_000, true],
      ['planning.fileBudget', 8, true],
      ['ejection.enabled', true, true],
      ['pets.enabled', false, true],
      ['pets.visible', false, true],
      ['ci.checks', CI_CHECKS, false, true],
      ['environments', ENVIRONMENTS, false, true],
      ['localRun.instruction', 'npm run dev', false, true],
      ['localRun.url', 'http://localhost:5173', false, true],
      ['localValidation.auto', true, false],
    ],
  },
  {
    title: 'Paths',
    seeds: [
      ['repoRoot', REPO, false],
      ['defaultBranch', 'main', true],
      ['worktreeRoot', `${REPO}/.lubbdubb/worktrees`, true],
      ['promptTemplatesDir', `${REPO}/.lubbdubb/prompts`, true],
      ['dbPath', '.lubbdubb/lubbdubb-v2.sqlite', true],
    ],
  },
  {
    title: 'Server',
    seeds: [
      ['port', 4300, true],
      ['host', '127.0.0.1', true],
      ['auth.enabled', true, true],
    ],
  },
];

function entry([path, value, isDefault, fromProject]: Seed): RunningConfigEntry[] {
  const field = FIELDS.find((f) => f.path === path);
  if (field === undefined) return [];
  return [
    {
      path,
      value,
      isDefault,
      ...(fromProject ? { fromProject } : {}),
      type: field.type,
      ...(field.options ? { options: field.options } : {}),
      access: field.access,
      live: LIVE.has(path),
      env: null,
      why: field.why,
      ...(field.ms ? { ms: true } : {}),
      ...(field.requiredWhen ? { requiredWhen: field.requiredWhen } : {}),
    },
  ];
}

const CONFIG_GROUPS: RunningConfigGroup[] = GROUPS.map((group) => ({
  title: group.title,
  entries: group.seeds.flatMap(entry),
}));

const CONFIG_TEXT = `${JSON.stringify(
  {
    integrations: { sourceControl: 'github', issues: 'github' },
    userId: 'you',
    repoRoot: REPO,
    heartbeatIntervalMs: 15_000,
    maxConcurrentAgents: 5,
    standup: { time: '09:15' },
    localValidation: { auto: true },
  },
  null,
  2,
)}\n`;

function runningConfig(): RunningConfigPayload {
  return {
    groups: CONFIG_GROUPS,
    file: CONFIG_FILE,
    projectFile: PROJECT_FILE,
    text: CONFIG_TEXT,
    revision: 'demo-7f3a91c2',
    pending: [],
    canRestart: true,
  };
}

const PROMPT_REGISTRY = {
  ...ISSUE_PROMPTS,
  ...VALIDATION_PROMPTS,
  ...PULL_REQUEST_PROMPTS,
  ...TICKET_PROMPTS,
  ...SUPERVISOR_PROMPTS,
  ...PRIORITIES_PROMPTS,
  ...STANDUP_PROMPTS,
  ...SIGNALS_PROMPTS,
  ...INBOX_PROMPTS,
};

function prompts(): PromptsPayload {
  return {
    dir: `${REPO}/.lubbdubb/prompts`,
    templates: Object.entries(PROMPT_REGISTRY).map(([id, def]) => ({
      id: id as PromptsPayload['templates'][number]['id'],
      doc: def.doc,
      placeholders: def.placeholders,
      template: def.template,
      overridden: false,
    })),
  };
}

function ciPolicy(): CiPolicyPayload {
  return {
    policy: {
      rules: [
        {
          match: '^build$',
          states: ['failing'],
          statesInherited: true,
          onFailure: 'dispatch',
          inherited: false,
          guidance: null,
          urgent: false,
        },
        {
          match: '^test',
          states: ['failing', 'pending'],
          statesInherited: false,
          onFailure: 'dispatch',
          inherited: false,
          guidance: 'A flaky checkout test is retried once before an agent is sent.',
          urgent: true,
        },
        {
          match: '^lighthouse',
          states: ['failing'],
          statesInherited: true,
          onFailure: 'ignore',
          inherited: false,
          guidance: null,
          urgent: false,
        },
      ],
      unmatched: 'dispatch',
      policyKinds: null,
    },
  };
}

const TOOL_DESCRIPTIONS: Partial<Record<(typeof DESKTOP_TOOL_NAMES)[number], string>> = {
  goal_read: 'Read one goal: its plan, parts, agents, pull requests and what it is waiting on.',
  fleet_status: 'What the fleet is doing right now — agents out, the cap, and whether dispatch is paused.',
  attention_read: 'What the harness is waiting on you for, most urgent first.',
  escalation_answer: 'Answer an escalation an agent raised.',
  ask_next: 'The next ask in your queue, with what to read before answering it.',
  plan_read: 'Read a goal’s plan as the planner wrote it.',
  validation_read: 'Read a goal’s check set and the evidence each check holds.',
  pr_read: 'Read a pull request: its CI, its review threads and the goal it carries.',
};

function mcp(): McpChannelPayload {
  return {
    running: true,
    credentialPath: CREDENTIAL,
    tools: DESKTOP_TOOL_NAMES.flatMap((name) => {
      const description = TOOL_DESCRIPTIONS[name];
      return description === undefined ? [] : [{ name, description }];
    }),
  };
}

function setup(): SetupPayload {
  return {
    configFile: CONFIG_FILE,
    configFileExists: true,
    prefill: { email: 'you@example.com', repoRoot: REPO, repoRootIsSelf: false },
    setupSkill: null,
    checks: [
      {
        id: 'pointed',
        label: 'Pointed at real work',
        verdict: 'ok',
        detail: 'issues via github, source control via github',
      },
      { id: 'credential', label: 'Credential', verdict: 'ok', detail: 'GITHUB_TOKEN present' },
      { id: 'identity', label: 'Who you are', verdict: 'ok', detail: 'userId is you' },
      { id: 'agent', label: 'Agent runtime', verdict: 'ok', detail: '2.1.30 (Claude Code)' },
      { id: 'billing', label: 'Model billing', verdict: 'ok', detail: 'no ANTHROPIC_API_KEY in the environment' },
    ],
  };
}

function plugin(): PluginStatusPayload {
  return {
    bundle: { marketplaceDir: '/Users/you/.lubbdubb/plugin', version: PLUGIN_VERSION },
    skills: PLUGIN_SKILLS,
    legacySkill: false,
    state: 'current',
    installed: PLUGIN_VERSION,
  };
}

export const demoSettingsRoutes: DemoRoutes = {
  '/api/features': (_url, now): FeatureBoardPayload => featureBoard(now),
  '/api/pets/catalogue': (): PetCatalogue => PET_CATALOGUE,
  '/api/config': (): RunningConfigPayload => runningConfig(),
  '/api/prompts': (): PromptsPayload => prompts(),
  '/api/ci-policy': (): CiPolicyPayload => ciPolicy(),
  '/api/mcp': (): McpChannelPayload => mcp(),
  '/api/setup': (): SetupPayload => setup(),
  '/api/plugin': (): PluginStatusPayload => plugin(),
};
