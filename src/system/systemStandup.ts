import type { Config } from '../config/config.js';
import type { PromptTemplates } from '../dispatcher/promptTemplates.js';
import type { Harness } from '../harness.js';
import type { StandupBrain } from '../standup/brain.js';
import { ClaudeStandupBrain } from '../standup/runner.js';
import { StandupDesk } from '../standup/standupDesk.js';
import type { SupervisorFeed } from '../supervisor/feed.js';
import type { LoginPort } from '../supervisor/loginGate.js';
import type { AgentRuntime, BuildOptions, Foundation } from './systemFoundation.js';
import { launchableSpawner } from './systemSupervisor.js';

// → docs/spec/standup.md

export function buildStandup(
  config: Config,
  opts: Pick<BuildOptions, 'standupBrain'>,
  base: Pick<Foundation, 'store' | 'errors'>,
  wiring: {
    supervisor: { feed: SupervisorFeed; login: LoginPort };
    harness: Harness;
    channels: { prompts: PromptTemplates };
    runtime: Pick<AgentRuntime, 'spawner' | 'reapTree' | 'realTransport'>;
  },
): StandupDesk | null {
  const brain = opts.standupBrain ?? realBrain(config, wiring.channels.prompts, wiring.runtime);
  if (brain === null) return null;
  const desk = new StandupDesk({
    store: base.store,
    feed: wiring.supervisor.feed,
    login: wiring.supervisor.login,
    errors: base.errors,
    brain,
    policy: () => config.standup,
    upcoming: () => wiring.harness.upcoming?.items ?? null,
  });
  desk.start();
  wiring.harness.on('cycle:end', () => desk.run());
  wiring.supervisor.login.on('retry', () => desk.run());
  return desk;
}

function realBrain(
  config: Config,
  prompts: PromptTemplates,
  runtime: Pick<AgentRuntime, 'spawner' | 'reapTree' | 'realTransport'>,
): StandupBrain | null {
  const spawn = launchableSpawner({}, runtime);
  if (spawn === null) return null;
  return new ClaudeStandupBrain({
    mcpConfigKey: 'standup.mcpConfig',
    command: config.claudeCommand,
    cwd: config.repoRoot,
    policy: () => config.standup,
    systemPrompt: () => prompts.render('standup', { skill: config.standup.skill }),
    spawn,
    reap: runtime.reapTree,
  });
}
