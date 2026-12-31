import type { ConsoleTab } from './actions.js';

// → docs/spec/feed.md#the-orchestrator-tab

export type OrchView = 'cycles' | 'feed' | 'trace';
const ORCH_VIEWS: readonly OrchView[] = ['cycles', 'feed', 'trace'];
export type SourceView = 'inbox' | 'signals' | 'reads' | 'decisions' | 'step-ins' | 'history';
const SOURCE_VIEWS: readonly SourceView[] = ['inbox', 'signals', 'reads', 'decisions', 'step-ins', 'history'];
export type SupervisorView = 'wakes' | 'transcript' | 'notes' | 'history';
export const SUPERVISOR_VIEWS: readonly SupervisorView[] = ['wakes', 'transcript', 'notes', 'history'];
export const SUPERVISOR_VIEW_LABEL: Record<SupervisorView, string> = {
  wakes: 'Wakes',
  transcript: 'Transcript',
  notes: 'Notes',
  history: 'History',
};

/** Where the Orchestrator, Sources and the goal page's Supervisor tabs are: their views, the open cycle and the session read. */
export interface OrchPlace {
  /** The supervisor the Orchestrator tab has open, by its key (an issue's number, `0` the fleet, a module's negative), or null for all. → docs/spec/feed.md#the-orchestrator-tab */
  feedGoal: number | null;
  orchView: OrchView;
  /** The cycle the Orchestrator tab has open, by id, or null for the newest. */
  orchCycle: string | null;
  /** What the Trace view follows back: `task:<id>`, `decision:<id>` or `pick:<id>`, or null for none. */
  orchTrace: string | null;
  supervisorView: SupervisorView;
  /** The saved session the transcript draws, or null for the one in use. */
  supervisorSession: string | null;
  /** The Sources tab's view, or null for its first. → docs/spec/inbox.md#the-sources-tab */
  sourceView: SourceView | null;
}

export const ORCH_NOWHERE: OrchPlace = {
  feedGoal: null,
  orchView: 'cycles',
  orchCycle: null,
  orchTrace: null,
  supervisorView: 'wakes',
  supervisorSession: null,
  sourceView: null,
};

function choice<T extends string>(value: string | null, choices: readonly T[], fallback: T): T {
  return choices.find((c) => c === value) ?? fallback;
}

export function readOrch(query: URLSearchParams): OrchPlace {
  const fgoal = query.get('fgoal');
  const goal = Number(fgoal);
  return {
    feedGoal: fgoal !== null && fgoal !== '' && Number.isInteger(goal) ? goal : null,
    orchView: choice(query.get('ov'), ORCH_VIEWS, 'cycles'),
    orchCycle: query.get('oc') || null,
    orchTrace: query.get('ot') || null,
    supervisorView: choice(query.get('sv'), SUPERVISOR_VIEWS, 'wakes'),
    supervisorSession: query.get('ss') || null,
    sourceView: SOURCE_VIEWS.find((v) => v === query.get('src')) ?? null,
  };
}

const RETIRED_VIEWS = new Map<string, { tab: ConsoleTab; sourceView: SourceView | null }>([
  ['standup', { tab: 'home', sourceView: null }],
  ['signals', { tab: 'inbox', sourceView: 'signals' }],
  ['reads', { tab: 'inbox', sourceView: 'reads' }],
]);

/** Where a saved link to an Orchestrator view that moved now lands. → docs/spec/feed.md#the-orchestrator-tab */
export function retiredOrchView(query: URLSearchParams): { tab: ConsoleTab; sourceView: SourceView | null } | null {
  if (query.get('tab') !== 'feed') return null;
  return RETIRED_VIEWS.get(query.get('ov') ?? '') ?? null;
}

export function writeOrch(query: URLSearchParams, place: OrchPlace): void {
  if (place.feedGoal !== null) query.set('fgoal', String(place.feedGoal));
  if (place.orchView !== 'cycles') query.set('ov', place.orchView);
  if (place.orchCycle !== null) query.set('oc', place.orchCycle);
  if (place.orchTrace !== null) query.set('ot', place.orchTrace);
  if (place.supervisorView !== 'wakes') query.set('sv', place.supervisorView);
  if (place.supervisorSession !== null) query.set('ss', place.supervisorSession);
  if (place.sourceView !== null) query.set('src', place.sourceView);
}
