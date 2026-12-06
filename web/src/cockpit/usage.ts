import type { ControlUsage, PlaceKey, UiUsageEvent } from '../types.js';
import type { ConsolePanel, ConsoleTab } from './actions.js';
import type { Place } from './place.js';
import { api } from '../api.js';

// → docs/spec/17-cockpit.md#the-address-bar

export function logUsage(event: UiUsageEvent, at?: PlaceKey): void {
  try {
    const [subject, verb] = event.split('.') as [string, string];
    queue.push({ subject, verb, place: at ?? place, arrival });
    if (queue.length >= BATCH_MAX) flush();
    else schedule();
  } catch {
    // Unreachable in practice — the whole body is a push onto an array — and
    // swallowed anyway, because the caller is a click handler on a control that
    // has to keep working whatever happens here.
  }
}

export function logControl(usage: ControlUsage, at?: PlaceKey): void {
  if (typeof usage === 'string') logUsage(usage, at);
}

export function placeNow(): PlaceKey {
  return place;
}

let place: PlaceKey = 'overview';
let arrival: 'linked' | 'direct' = 'direct';

export function notePlace(next: PlaceKey, how: 'linked' | 'direct'): void {
  place = next;
  arrival = how;
}

interface Pending {
  subject: string;
  verb: string;
  place: PlaceKey;
  arrival: 'linked' | 'direct';
}

const queue: Pending[] = [];

const BATCH_MAX = 500;

const FLUSH_MS = 10_000;

let timer: ReturnType<typeof setTimeout> | null = null;

let flushOnHide = false;

function schedule(): void {
  if (!flushOnHide && typeof window !== 'undefined') {
    window.addEventListener('pagehide', flush);
    flushOnHide = true;
  }
  if (timer !== null) return;
  timer = setTimeout(() => {
    timer = null;
    flush();
  }, FLUSH_MS);
}

function flush(): void {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  if (queue.length === 0) return;
  const events = queue.splice(0, queue.length);
  try {
    void api.logUsageEvents(events);
  } catch {
    // Fire-and-forget in full: a failure to even start the request is a lost row,
    // and a lost row is explicitly the cost this design accepts.
  }
}

export function placeReach(place: Place): { key: PlaceKey; view: UiUsageEvent | null } {
  if (place.hatch !== null) return { key: 'hatch', view: 'pet.view' };
  if (place.scratchpad !== null) return { key: 'scratchpad', view: 'scratchpad.view' };
  if (place.plan !== null) return { key: 'plan', view: 'plan.view' };
  if (place.retro !== null) return { key: 'retro', view: 'retro.view' };
  if (place.agent !== null) return { key: 'agent', view: 'agent.view' };
  const panel = place.panel;
  if (panel !== null && typeof panel === 'object') return { key: 'ask', view: 'escalation.view' };
  if (panel !== null) {
    const reach = PANEL_REACH[panel];
    if (reach !== undefined) return { key: reach.key, view: `${reach.subject}.view` };
  }
  if (place.pr !== null) return { key: 'pr', view: 'pr.view' };
  if (place.goal !== null) return { key: 'goal', view: 'goal.view' };
  return TAB_REACH[place.tab];
}

type Panel = Exclude<ConsolePanel, null | { ask: string }>;

type PanelSubject =
  'fault' | 'job' | 'upgrade' | 'local-run' | 'config' | 'record' | 'roadmap' | 'queue' | 'signal' | 'environment';

type TabView = Extract<UiUsageEvent, `${string}.view`>;

const PANEL_REACH: Record<Panel, { key: PlaceKey; subject: PanelSubject }> = {
  faults: { key: 'faults', subject: 'fault' },
  launch: { key: 'launch', subject: 'job' },
  build: { key: 'build', subject: 'upgrade' },
  localRun: { key: 'local-run', subject: 'local-run' },
  setup: { key: 'setup', subject: 'config' },
  record: { key: 'record', subject: 'record' },
  roadmap: { key: 'roadmap', subject: 'roadmap' },
  upnext: { key: 'upnext', subject: 'queue' },
  signals: { key: 'signals', subject: 'signal' },
  environments: { key: 'environments', subject: 'environment' },
  tenants: { key: 'environments', subject: 'environment' },
};

export function panelUsage(panel: Panel): ControlUsage {
  return { counted: `${PANEL_REACH[panel].subject}.view` };
}

export function panelClose(panel: Panel): ControlUsage {
  return `${PANEL_REACH[panel].subject}.close`;
}

const TAB_REACH: Record<ConsoleTab, { key: PlaceKey; view: TabView }> = {
  home: { key: 'home', view: 'home.view' },
  overview: { key: 'overview', view: 'fleet.view' },
  needs: { key: 'needs', view: 'listen.view' },
  prs: { key: 'prs', view: 'listen.view' },
  inflight: { key: 'inflight', view: 'work.view' },
  tickets: { key: 'tickets', view: 'ticket.view' },
  features: { key: 'features', view: 'feature.view' },
  bots: { key: 'bots', view: 'bot-pr.view' },
  handled: { key: 'handled', view: 'handled.view' },
  inbox: { key: 'inbox', view: 'inbox.view' },
  reviewers: { key: 'reviewers', view: 'pr-assignee.view' },
  errors: { key: 'errors', view: 'app-error.view' },
  insights: { key: 'insights', view: 'insights.view' },
  pets: { key: 'pets', view: 'pet.view' },
  config: { key: 'config', view: 'config.view' },
  feed: { key: 'feed', view: 'feed.view' },
};

export function tabUsage(tab: ConsoleTab): ControlUsage {
  return { counted: TAB_REACH[tab].view };
}
