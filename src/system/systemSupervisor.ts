import type { Config } from '../config/config.js';
import type { PromptTemplates } from '../dispatcher/promptTemplates.js';
import type { EscalationInbox } from '../escalation/escalationInbox.js';
import type { Listener } from '../listen/listener.js';
import {
  defaultSupervisorConfigDir,
  defaultSupervisorSocketPath,
  SupervisorChannel,
} from '../mcp/supervisorChannel.js';
import type { SupervisorBrain } from '../supervisor/brain.js';
import type { MenuReader, SupervisorDeps } from '../supervisor/deps.js';
import { SupervisorEvents } from '../supervisor/events.js';
import { SupervisorFeed } from '../supervisor/feed.js';
import { supervisorGoalView } from '../supervisor/goalView.js';
import { ClaudeSupervisorBrain } from '../supervisor/runner.js';
import { wireSupervisorSources as wireSources } from '../supervisor/sources.js';
import { SupervisorDesk } from '../supervisor/supervisorDesk.js';
import type { AgentRuntime, BuildOptions, Foundation } from './systemFoundation.js';

// → docs/spec/02-supervisor.md

export interface SupervisorParts {
  feed: SupervisorFeed;
  events: SupervisorEvents;
  deps: SupervisorDeps;
  desk: SupervisorDesk;
  channel: SupervisorChannel;
}

interface SupervisorWiring {
  fleet: { escalations: EscalationInbox };
  listener: Listener;
  channels: { prompts: PromptTemplates };
  runtime: Pick<AgentRuntime, 'spawner' | 'reapTree'>;
}

export function buildSupervisor(
  config: Config,
  opts: Pick<BuildOptions, 'supervisorBrain'>,
  base: Pick<Foundation, 'store' | 'errors'>,
  wiring: SupervisorWiring,
): SupervisorParts {
  const { store, errors } = base;
  const feed = new SupervisorFeed(store);
  const events = new SupervisorEvents({ store, config, errors });
  const noMenu: MenuReader = { menuFor: () => [] };

  const deps: SupervisorDeps = {
    store,
    config,
    feed,
    events,

    now: () => new Date(),

    menu: noMenu,

    triggerCycle: () => {},

    escalations: wiring.fleet.escalations,

    listener: wiring.listener,

    goalView: (goal) => supervisorGoalView({ store, environments: config.environments }, goal),
  };

  const channel = new SupervisorChannel({
    socketPath: defaultSupervisorSocketPath(),
    configDir: defaultSupervisorConfigDir(),
    deps: () => deps,
    errors,
  });
  const brain = opts.supervisorBrain ?? realBrain(config, wiring, channel);
  const desk = new SupervisorDesk({ deps, brain, errors });
  desk.start();

  return { feed, events, deps, desk, channel };
}

function realBrain(config: Config, wiring: SupervisorWiring, channel: SupervisorChannel): SupervisorBrain {
  return new ClaudeSupervisorBrain({
    command: config.claudeCommand,
    cwd: config.repoRoot,
    model: config.supervisor.model,
    effort: config.supervisor.effort,
    systemPrompt: () => wiring.channels.prompts.render('supervisor', { skill: config.supervisor.skill }),
    channel,
    spawn: wiring.runtime.spawner,
    reap: wiring.runtime.reapTree,
  });
}

/** What only exists once the harness does: the local-cycle trigger, and the sources it emits. */
export function wireSupervisor(
  config: Config,
  parts: SupervisorParts,
  base: Pick<Foundation, 'store' | 'errors'>,
  late: {
    cycles: { request(): void };
    harness: Parameters<typeof wireSources>[1];
    agents: Parameters<typeof wireSources>[2];
  },
): void {
  parts.deps.triggerCycle = () => late.cycles.request();
  if (config.decider !== 'supervisor') return;
  wireSources({ store: base.store, events: parts.events, errors: base.errors }, late.harness, late.agents);
}
