import type { Config } from '../config/config.js';
import type { PromptTemplates } from '../dispatcher/promptTemplates.js';
import { discussionRepoFolder } from '../discussions/discussionFile.js';
import type { Harness } from '../harness.js';
import { InboxFiles } from '../inbox/inboxFiles.js';
import { InboxMatchDesk } from '../inbox/matchDesk.js';
import { ClaudeInboxBrain, type InboxBrain } from '../inbox/runner.js';
import { InboxSortDesk } from '../inbox/sortDesk.js';
import {
  ClaudeTeamsScanner,
  TeamsScanDesk,
  teamsSettings,
  type TeamsScanner,
  type TeamsSettings,
} from '../inbox/teams.js';
import type { AgentRuntime, BuildOptions, Foundation } from './systemFoundation.js';
import { launchableSpawner } from './systemSupervisor.js';

// → docs/spec/inbox.md

export function buildInbox(
  config: Config,
  opts: Pick<BuildOptions, 'inboxBrain' | 'teamsScanner' | 'supervisorSpawner'>,
  base: Pick<Foundation, 'store' | 'errors'>,
  wiring: {
    harness: Harness;
    channels: { prompts: PromptTemplates };
    runtime: Pick<AgentRuntime, 'spawner' | 'reapTree' | 'realTransport'>;
  },
): {
  inbox: InboxFiles;
  inboxSorter: InboxSortDesk | null;
  inboxMatcher: InboxMatchDesk | null;
  teams: TeamsScanDesk | { off: string } | null;
} {
  const inbox = new InboxFiles({ dir: config.discussionsDir, repo: discussionRepoFolder(config), errors: base.errors });
  const brain = opts.inboxBrain ?? realBrain(config, wiring.channels.prompts, wiring.runtime);
  const sorter = brain === null || !inbox.enabled ? null : buildSorter(config, base, wiring, inbox, brain);
  const matcher =
    brain === null || !inbox.enabled ? null : new InboxMatchDesk({ files: inbox, brain, errors: base.errors });
  const teams = inbox.enabled ? buildTeams(config, opts, base, wiring, inbox, sorter) : null;
  return { inbox, inboxSorter: sorter, inboxMatcher: matcher, teams };
}

function buildTeams(
  config: Config,
  opts: Pick<BuildOptions, 'teamsScanner' | 'supervisorSpawner'>,
  base: Pick<Foundation, 'errors'>,
  wiring: Parameters<typeof buildInbox>[3],
  inbox: InboxFiles,
  sorter: InboxSortDesk | null,
): TeamsScanDesk | { off: string } | null {
  const settings = teamsSettings(config.inboxTeams);
  if (settings === null) return null;
  if ('off' in settings) {
    base.errors.record({ source: 'cycle', message: `The Teams inbox source is off: ${settings.off}.`, detail: null });
    return settings;
  }
  const scanner = opts.teamsScanner ?? realScanner(config, settings.ok, opts, wiring.channels.prompts, wiring.runtime);
  if (scanner === null) return { off: 'no claude turn may launch here' };
  const desk = new TeamsScanDesk({
    files: inbox,
    scanner,
    settings: settings.ok,
    errors: base.errors,
    saved: () => sorter?.nudge(),
  });
  wiring.harness.on('cycle:end', () => desk.run());
  return desk;
}

function buildSorter(
  config: Config,
  base: Pick<Foundation, 'store' | 'errors'>,
  wiring: { harness: Harness },
  inbox: InboxFiles,
  brain: InboxBrain,
): InboxSortDesk {
  const desk = new InboxSortDesk({
    files: inbox,
    brain,
    errors: base.errors,
    issues: () => base.store.world.getWorldBaseline()?.issues ?? [],
    containerTypes: config.issueContainerTypes,
  });
  desk.start();
  wiring.harness.on('cycle:end', () => desk.run());
  return desk;
}

function realScanner(
  config: Config,
  settings: TeamsSettings,
  opts: Pick<BuildOptions, 'supervisorSpawner'>,
  prompts: PromptTemplates,
  runtime: Pick<AgentRuntime, 'spawner' | 'reapTree' | 'realTransport'>,
): TeamsScanner | null {
  const spawn = launchableSpawner(opts, runtime);
  if (spawn === null) return null;
  return new ClaudeTeamsScanner({
    command: config.claudeCommand,
    cwd: config.repoRoot,
    systemPrompt: () => prompts.render('inbox-teams-scan', {}),
    settings,
    spawn,
    reap: runtime.reapTree,
  });
}

function realBrain(
  config: Config,
  prompts: PromptTemplates,
  runtime: Pick<AgentRuntime, 'spawner' | 'reapTree' | 'realTransport'>,
): InboxBrain | null {
  const spawn = launchableSpawner({}, runtime);
  if (spawn === null) return null;
  return new ClaudeInboxBrain({
    command: config.claudeCommand,
    cwd: config.repoRoot,
    systemPrompt: () => prompts.render('inbox-sort', {}),
    matchPrompt: () => prompts.render('inbox-match', {}),
    policy: config.inbox,
    spawn,
    reap: runtime.reapTree,
  });
}
