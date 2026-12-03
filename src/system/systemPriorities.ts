import type { Config } from '../config/config.js';
import type { PromptTemplates } from '../dispatcher/promptTemplates.js';
import type { Harness } from '../harness.js';
import type { PrioritiesBrain } from '../priorities/brain.js';
import { PrioritiesDesk } from '../priorities/prioritiesDesk.js';
import { ClaudePrioritiesBrain } from '../priorities/runner.js';
import type { SupervisorFeed } from '../supervisor/feed.js';
import type { AgentRuntime, BuildOptions, Foundation } from './systemFoundation.js';
import { launchableSpawner } from './systemSupervisor.js';

// → docs/spec/14-priorities.md

export function buildPriorities(
  config: Config,
  opts: Pick<BuildOptions, 'prioritiesBrain' | 'supervisorSpawner'>,
  base: Pick<Foundation, 'store' | 'errors' | 'runtimeControl'>,
  wiring: {
    feed: SupervisorFeed;
    harness: Harness;
    cycles: { request(): void };
    prompts: PromptTemplates;
    runtime: Pick<AgentRuntime, 'spawner' | 'reapTree' | 'realTransport'>;
  },
): PrioritiesDesk | null {
  const brain = opts.prioritiesBrain ?? realBrain(config, opts, wiring);
  if (brain === null) return null;
  const { store, errors, runtimeControl } = base;
  const desk = new PrioritiesDesk({
    store,
    feed: wiring.feed,
    errors,
    brain,
    policy: () => config.priorities,
    upcoming: () => wiring.harness.upcoming?.items ?? null,
    slots: () => ({
      cap: runtimeControl.cap,
      free: Math.max(0, runtimeControl.cap - store.agents.countLiveAgents()),
    }),
    requestCycle: () => wiring.cycles.request(),
  });
  desk.start();
  wiring.harness.on('cycle:end', () => desk.run());
  return desk;
}

function realBrain(
  config: Config,
  opts: Pick<BuildOptions, 'supervisorSpawner'>,
  wiring: { prompts: PromptTemplates; runtime: Pick<AgentRuntime, 'spawner' | 'reapTree' | 'realTransport'> },
): PrioritiesBrain | null {
  const spawn = launchableSpawner(opts, wiring.runtime);
  if (spawn === null) return null;
  return new ClaudePrioritiesBrain({
    command: config.claudeCommand,
    cwd: config.repoRoot,
    model: config.priorities.model,
    effort: config.priorities.effort,
    mcpConfig: config.priorities.mcpConfig,
    systemPrompt: () => wiring.prompts.render('priorities', { skill: config.priorities.skill }),
    spawn,
    reap: wiring.runtime.reapTree,
  });
}
