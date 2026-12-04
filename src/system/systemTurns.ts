import type { Config } from '../config/config.js';
import type { PrioritiesDesk } from '../priorities/prioritiesDesk.js';
import type { SignalsDesk } from '../signals/signalsDesk.js';
import type { StandupDesk } from '../standup/standupDesk.js';
import type { BuildOptions, Foundation } from './systemFoundation.js';
import { buildPriorities } from './systemPriorities.js';
import { buildSignals } from './systemSignals.js';
import { buildStandup } from './systemStandup.js';

// → docs/spec/14-priorities.md, docs/spec/17-standup.md, docs/spec/20-signals.md

/** The fleet-wide model turns that run beside the cycle. */
export function fleetTurns(
  config: Config,
  opts: BuildOptions,
  base: Foundation,
  wiring: Parameters<typeof buildPriorities>[3] & Parameters<typeof buildSignals>[3],
): { priorities: PrioritiesDesk | null; standup: StandupDesk | null; signals: SignalsDesk | null } {
  return {
    priorities: buildPriorities(config, opts, base, wiring),
    standup: buildStandup(config, opts, base, wiring),
    signals: buildSignals(config, opts, base, wiring),
  };
}
