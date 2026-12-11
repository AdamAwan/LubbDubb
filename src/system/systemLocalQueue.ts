import type { Config } from '../config/config.js';
import type { AgentManager } from '../agents/agentManager.js';
import { LocalQueueDesk } from '../localQueue/desk.js';

export type { LocalQueueDesk };
import { gitPrepare, type Prepare } from '../localQueue/prepare.js';
import { goalPullRequests } from '../localQueue/goalPrs.js';
import type { LocalRunner } from '../localRun/runner.js';
import type { LocalValidationAutoPress } from '../validation/local/auto.js';
import type { BuildOptions, Foundation, LateBinding } from './systemFoundation.js';
import type { SupervisorParts } from './systemSupervisor.js';

// → docs/spec/37-the-local-queue.md

const PROBE_TIMEOUT_MS = 5_000;

async function httpProbe(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    await response.body?.cancel();
    return response.status < 500;
  } catch {
    return false;
  }
}

const NO_GIT: Prepare = () =>
  Promise.resolve({ ok: false, conflict: false, error: 'this build has no git to prepare a checkout with' });

interface LocalQueueNeighbours {
  agents: AgentManager;
  localRun: LocalRunner;
  supervisor: Pick<SupervisorParts, 'events' | 'feed'>;
  cycle: () => void;
}

function buildLocalQueue(
  config: Config,
  opts: BuildOptions,
  base: Pick<Foundation, 'store' | 'errors'>,
  { agents, localRun, supervisor, cycle }: LocalQueueNeighbours,
): LocalQueueDesk {
  const desk = new LocalQueueDesk({
    store: base.store,
    integrationBranch: config.defaultBranch,
    policy: () => config.localQueue,
    prepare: opts.localQueuePrepare ?? (opts.gitObserver ? NO_GIT : gitPrepare(config.repoRoot, config.defaultBranch)),
    probe: opts.localQueueProbe ?? httpProbe,
    holder: () => localRun.holder(),
    goalPullRequests: (goal) => goalPullRequests(base.store, goal, base.store.world.getWorldBaseline()),
    look: {
      start: async (originRef) => {
        const started = await localRun.start(originRef);
        return started.ok ? { ok: true } : { ok: false, error: started.error };
      },
      stop: () => localRun.stop('the local queue ended the look'),
      live: (originRef) => base.store.localRuns.liveLocalRun()?.originRef === originRef,
    },
    killAgent: (agentId) => agents.kill(agentId),
    events: supervisor.events,
    feed: supervisor.feed,
    cycle,
    errors: base.errors,
    now: () => Date.now(),
  });
  agents.on('done', () => void desk.run());
  return desk;
}

/** Builds the desk and hands it to the supervisor desk, which the environment supervisor's tools read. */
export function wireLocalQueue(
  config: Config,
  opts: BuildOptions,
  base: Pick<Foundation, 'store' | 'errors'>,
  parts: {
    fleet: { agents: AgentManager };
    local: { localRun: LocalRunner };
    supervisor: Pick<SupervisorParts, 'events' | 'feed' | 'deps'>;
    pulse: { localCycles: { request(): void } };
  },
): LocalQueueDesk {
  const desk = buildLocalQueue(config, opts, base, {
    agents: parts.fleet.agents,
    localRun: parts.local.localRun,
    supervisor: parts.supervisor,
    cycle: () => parts.pulse.localCycles.request(),
  });
  parts.supervisor.deps.localQueue = () => desk;
  return desk;
}

/** With the queue on, the automatic press stands down and the queue's pass runs instead. */
export function localQueueHarnessDeps(config: Config, late: LateBinding) {
  return {
    localQueueOn: () => config.localQueue.on,
    localQueueSkill: () => config.localQueue.skill,
    localValidationAuto: {
      run: (world: Parameters<LocalValidationAutoPress['run']>[0]) =>
        config.localQueue.on ? Promise.resolve() : late.get().localValidationAuto.run(world),
    },
    localQueue: { run: () => late.get().localQueue.run() },
  };
}
