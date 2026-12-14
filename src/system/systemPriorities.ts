import type { Config } from '../config/config.js';
import type { PromptTemplates } from '../dispatcher/promptTemplates.js';
import type { Harness } from '../harness.js';
import type { PrioritiesBrain } from '../priorities/brain.js';
import type { QueueOwner } from '../priorities/message.js';
import { PrioritiesDesk } from '../priorities/prioritiesDesk.js';
import { ClaudePrioritiesBrain } from '../priorities/runner.js';
import { liveFeatureOf } from '../supervisor/feature/features.js';
import type { SupervisorFeed } from '../supervisor/feed.js';
import type { LoginPort } from '../supervisor/loginGate.js';
import { liveModuleOf, moduleFor } from '../supervisor/module/modules.js';
import type { Store } from '../store/store.js';
import type { AgentRuntime, BuildOptions, Foundation, LateBinding } from './systemFoundation.js';
import { launchableSpawner } from './systemSupervisor.js';

// → docs/spec/priorities.md

export function buildPriorities(
  config: Config,
  opts: Pick<BuildOptions, 'prioritiesBrain'>,
  base: Pick<Foundation, 'store' | 'errors' | 'runtimeControl'>,
  wiring: {
    supervisor: { feed: SupervisorFeed; login: LoginPort };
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
    login: wiring.supervisor.login,
    errors,
    brain,
    policy: () => config.priorities,
    upcoming: () => wiring.harness.upcoming?.items ?? null,
    asks: () =>
      wiring.late
        .get()
        .askSnapshot()
        .queue.filter((ask) => ask.goalRef !== null),
    owners: (goal) => ownersOf({ store, config }, goal),
    slots: () => ({
      cap: runtimeControl.cap,
      free: Math.max(0, runtimeControl.cap - store.agents.countLiveAgents()),
    }),
    requestCycle: () => wiring.pulse.localCycles.request(),
  });
  desk.start();
  wiring.harness.on('cycle:end', () => desk.run());
  wiring.supervisor.login.on('retry', () => desk.run());
  return desk;
}

/** → docs/spec/priorities.md#the-owners-case */
function ownersOf(deps: { store: Store; config: Config }, goal: number): QueueOwner[] {
  const { store } = deps;
  const owners: QueueOwner[] = [];
  const feature = liveFeatureOf(deps, goal);
  if (feature !== null) {
    const title = store.world.getWorldBaseline()?.issues.find((i) => i.number === feature)?.title;
    owners.push({ label: `feature #${feature}${title ? `: ${title}` : ''}`, case: store.supervisor.getCase(feature) });
  }
  const placed = store.features.featureOf(goal)?.feature ?? null;
  const key = placed === null ? null : liveModuleOf(deps, placed);
  const module = key === null ? null : moduleFor(deps, key);
  if (key !== null && module !== null)
    owners.push({ label: `module ${module.name}`, case: store.supervisor.getCase(key) });
  return owners;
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
