import type { Config } from '../config/config.js';
import type { PromptTemplates } from '../dispatcher/promptTemplates.js';
import type { Harness } from '../harness.js';
import type { PrioritiesBrain } from '../priorities/brain.js';
import { PrioritiesDesk } from '../priorities/prioritiesDesk.js';
import { ClaudePrioritiesBrain } from '../priorities/runner.js';
import type { SupervisorFeed } from '../supervisor/feed.js';
import type { AgentRuntime, BuildOptions, Foundation, LateBinding } from './systemFoundation.js';
import { launchableSpawner } from './systemSupervisor.js';

// → docs/spec/14-priorities.md

export function buildPriorities(
  config: Config,
  opts: Pick<BuildOptions, 'prioritiesBrain'>,
  base: Pick<Foundation, 'store' | 'errors' | 'runtimeControl'>,
  wiring: {
    supervisor: { feed: SupervisorFeed };
    harness: Harness;
    pulse: { localCycles: { request(): void } };
    channels: { prompts: PromptTemplates };
    runtime: Pick<AgentRuntime, 'spawner' | 'reapTree' | 'realTransport'>;
    late: LateBinding;
  },
): PrioritiesDesk | null {
  const brain = opts.prioritiesBrain ?? realBrain(config, wiring.channels.prompts, wiring.runtime);
  if (brain === null) return null;
  const { store, errors, runtimeControl } = base;
  const desk = new PrioritiesDesk({
    store,
    feed: wiring.supervisor.feed,
    errors,
    brain,
    policy: () => config.priorities,
    upcoming: () => wiring.harness.upcoming?.items ?? null,
    asks: () =>
      wiring.late
        .get()
        .askSnapshot()
        .queue.filter((ask) => ask.goalRef !== null),
    slots: () => ({
      cap: runtimeControl.cap,
      free: Math.max(0, runtimeControl.cap - store.agents.countLiveAgents()),
    }),
    requestCycle: () => wiring.pulse.localCycles.request(),
  });
  desk.start();
  wiring.harness.on('cycle:end', () => desk.run());
  return desk;
}

function realBrain(
  config: Config,
  prompts: PromptTemplates,
  runtime: Pick<AgentRuntime, 'spawner' | 'reapTree' | 'realTransport'>,
): PrioritiesBrain | null {
  const spawn = launchableSpawner({}, runtime);
  if (spawn === null) return null;
  return new ClaudePrioritiesBrain({
    mcpConfigKey: 'priorities.mcpConfig',
    command: config.claudeCommand,
    cwd: config.repoRoot,
    policy: () => config.priorities,
    systemPrompt: () => prompts.render('priorities', { skill: config.priorities.skill }),
    spawn,
    reap: runtime.reapTree,
  });
}
