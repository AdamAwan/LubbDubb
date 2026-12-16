import type { Config } from '../config/config.js';
import type { PromptTemplates } from '../dispatcher/promptTemplates.js';
import type { Harness } from '../harness.js';
import type { SignalsBrain } from '../signals/brain.js';
import { signalsNeededSoon } from '../signals/needsSoon.js';
import { ClaudeSignalsBrain } from '../signals/runner.js';
import type { ScriptKeptSignal, SignalScripts } from '../signals/scriptSignals.js';
import { SignalsDesk } from '../signals/signalsDesk.js';
import type { SourceReads } from '../sources/reads.js';
import type { SupervisorEvents } from '../supervisor/events.js';
import type { SupervisorFeed } from '../supervisor/feed.js';
import type { LoginPort } from '../supervisor/loginGate.js';
import { anyBossLive, liveOwners, tellSourceChanged } from '../supervisor/sourceChanged.js';
import type { AgentRuntime, BuildOptions, Foundation } from './systemFoundation.js';
import { launchableSpawner } from './systemSupervisor.js';

// → docs/spec/signals.md

export function buildSignals(
  config: Config,
  opts: Pick<BuildOptions, 'signalsBrain'>,
  base: Pick<Foundation, 'store' | 'errors'>,
  wiring: {
    supervisor: { feed: SupervisorFeed; events: SupervisorEvents; login: LoginPort; deps: { reads: SourceReads } };
    harness: Harness;
    channels: { prompts: PromptTemplates };
    runtime: Pick<AgentRuntime, 'spawner' | 'reapTree' | 'realTransport'>;
  },
): SignalsDesk | null {
  const brain = opts.signalsBrain ?? realBrain(config, wiring.channels.prompts, wiring.runtime);
  if (brain === null) return null;
  const { store } = base;
  const desk = new SignalsDesk({
    store,
    feed: wiring.supervisor.feed,
    login: wiring.supervisor.login,
    errors: base.errors,
    brain,
    policy: () => config.signals,
    neededSoon: (now) =>
      signalsNeededSoon({
        priorities: config.priorities,
        standup: config.standup,
        upcoming: wiring.harness.upcoming?.items ?? null,
        standupWrittenSince: (iso) => store.standups.scheduledSince(iso),
        bossesLive: () => anyBossLive({ store, config }),
        now,
      }),
    owners: () => liveOwners({ store, config }),
    scripts: signalScripts(wiring.supervisor.deps.reads),
    entriesChanged: (refreshId, changed) =>
      tellSourceChanged({ store, config, events: wiring.supervisor.events }, refreshId, changed),
  });
  desk.start();
  wiring.harness.on('cycle:end', () => desk.run());
  wiring.supervisor.login.on('retry', () => desk.run());
  return desk;
}

/** The project scripts `sources.json` declares a signal for. → docs/spec/signals.md#a-signal-a-script-keeps */
function signalScripts(reads: SourceReads): SignalScripts {
  return {
    list: () => {
      const byName = new Map<string, ScriptKeptSignal>();
      for (const s of reads.scripts())
        if (s.origin === 'project' && s.signal !== null && !byName.has(s.signal.name))
          byName.set(s.signal.name, { script: s.name, signal: s.signal });
      return [...byName.values()];
    },
    run: ({ script, signal }) =>
      reads.runSignalScript({ kind: 'script', script, args: signal.args, sinceMinutes: signal.sinceMinutes }),
  };
}

function realBrain(
  config: Config,
  prompts: PromptTemplates,
  runtime: Pick<AgentRuntime, 'spawner' | 'reapTree' | 'realTransport'>,
): SignalsBrain | null {
  const spawn = launchableSpawner({}, runtime);
  if (spawn === null) return null;
  return new ClaudeSignalsBrain({
    mcpConfigKey: 'sources.mcpConfig',
    command: config.claudeCommand,
    cwd: config.repoRoot,
    policy: () => ({ ...config.signals, mcpConfig: config.sources.mcpConfig }),
    systemPrompt: () => prompts.render('signals', { skill: config.signals.skill }),
    spawn,
    reap: runtime.reapTree,
  });
}
