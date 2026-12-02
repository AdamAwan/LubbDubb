import type { Config } from '../config/config.js';
import type { EscalationInbox } from '../escalation/escalationInbox.js';
import type { Listener } from '../listen/listener.js';
import type { SupervisorDeps } from '../supervisor/deps.js';
import { SupervisorEvents } from '../supervisor/events.js';
import { SupervisorFeed } from '../supervisor/feed.js';
import { supervisorMenus } from '../supervisor/menus.js';
import type { Foundation } from './systemFoundation.js';

// → docs/spec/02-supervisor.md

export interface SupervisorParts {
  feed: SupervisorFeed;
  events: SupervisorEvents;
  deps: SupervisorDeps;
}

export function buildSupervisor(
  config: Config,
  base: Pick<Foundation, 'store' | 'errors'>,
  escalations: EscalationInbox,
  listener: Listener,
): SupervisorParts {
  const { store, errors } = base;
  const feed = new SupervisorFeed(store);
  const events = new SupervisorEvents({ store, config, errors });

  const deps: SupervisorDeps = {
    store,
    config,
    feed,
    events,

    now: () => new Date(),

    menu: supervisorMenus(store),

    triggerCycle: () => {},

    escalations,

    listener,

    goalView: (goal) => ({ goal }),
  };

  return { feed, events, deps };
}
