import { OutcomesDesk } from '../outcomes/desk.js';
import type { Config } from '../config/config.js';
import type { PrioritiesDesk } from '../priorities/prioritiesDesk.js';
import type { SignalsDesk } from '../signals/signalsDesk.js';
import type { StandupDesk } from '../standup/standupDesk.js';
import type { BuildOptions, Foundation } from './systemFoundation.js';
import { buildPriorities } from './systemPriorities.js';
import { buildSignals } from './systemSignals.js';
import { buildStandup } from './systemStandup.js';

// → docs/spec/priorities.md, docs/spec/standup.md, docs/spec/signals.md

/** The fleet-wide model turns that run beside the cycle. */
export function fleetTurns(
  config: Config,
  opts: BuildOptions,
  base: Foundation,
  wiring: Parameters<typeof buildPriorities>[3] & Parameters<typeof buildSignals>[3],
): {
  priorities: PrioritiesDesk | null;
  standup: StandupDesk | null;
  signals: SignalsDesk | null;
  outcomes: OutcomesDesk;
} {
  return {
    priorities: buildPriorities(config, opts, base, wiring),
    standup: buildStandup(config, opts, base, wiring),
    signals: buildSignals(config, opts, base, wiring),
    outcomes: new OutcomesDesk({ reads: wiring.supervisor.deps.reads, store: base.store, config }),
  };
}
