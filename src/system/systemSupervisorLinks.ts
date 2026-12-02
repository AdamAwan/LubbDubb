import type { Config } from '../config/config.js';
import type { SupervisedDispatcher } from '../dispatcher/supervisedDispatcher.js';
import type { EscalationInbox } from '../escalation/escalationInbox.js';
import type { Harness } from '../harness.js';
import type { Listener } from '../listen/listener.js';
import { wireOperatorAnswers } from '../supervisor/answers.js';
import type { Foundation } from './systemFoundation.js';
import { buildSupervisor, type SupervisorParts } from './systemSupervisor.js';

// → docs/spec/02-supervisor.md#events

interface FleetLinks {
  escalations: EscalationInbox;
  supervised: SupervisedDispatcher | null | undefined;
}

export function buildLinkedSupervisor(
  config: Config,
  base: Pick<Foundation, 'store' | 'errors'>,
  fleet: FleetLinks,
  listener: Listener,
  harness: Harness,
): SupervisorParts {
  const supervisor = buildSupervisor(config, base, fleet.escalations, listener);
  wireOperatorAnswers(base.store, fleet.escalations, supervisor.events);
  fleet.supervised?.connect(harness, supervisor.events);
  return supervisor;
}
