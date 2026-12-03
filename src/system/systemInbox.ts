import type { Config } from '../config/config.js';
import type { PromptTemplates } from '../dispatcher/promptTemplates.js';
import { discussionRepoFolder } from '../discussions/discussionFile.js';
import type { Harness } from '../harness.js';
import { InboxFiles } from '../inbox/inboxFiles.js';
import { ClaudeInboxBrain, type InboxBrain } from '../inbox/runner.js';
import { InboxSortDesk } from '../inbox/sortDesk.js';
import type { AgentRuntime, BuildOptions, Foundation } from './systemFoundation.js';
import { launchableSpawner } from './systemSupervisor.js';

// → docs/spec/16-inbox.md

export function buildInbox(
  config: Config,
  opts: Pick<BuildOptions, 'inboxBrain'>,
  base: Pick<Foundation, 'store' | 'errors'>,
  wiring: {
    harness: Harness;
    channels: { prompts: PromptTemplates };
    runtime: Pick<AgentRuntime, 'spawner' | 'reapTree' | 'realTransport'>;
  },
): { inbox: InboxFiles; inboxSorter: InboxSortDesk | null } {
  const inbox = new InboxFiles({ dir: config.discussionsDir, repo: discussionRepoFolder(config), errors: base.errors });
  const brain = opts.inboxBrain ?? realBrain(config, wiring.channels.prompts, wiring.runtime);
  if (brain === null || !inbox.enabled) return { inbox, inboxSorter: null };
  const desk = new InboxSortDesk({
    files: inbox,
    brain,
    errors: base.errors,
    issues: () => base.store.world.getWorldBaseline()?.issues ?? [],
    containerTypes: config.issueContainerTypes,
  });
  desk.start();
  wiring.harness.on('cycle:end', () => desk.run());
  return { inbox, inboxSorter: desk };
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
    spawn,
    reap: runtime.reapTree,
  });
}
