// → docs/spec/06-feed.md#the-orchestrator-tab

export type OrchView = 'cycles' | 'supervisors' | 'trace' | 'feed' | 'standup' | 'signals' | 'reads';
const ORCH_VIEWS: readonly OrchView[] = ['cycles', 'supervisors', 'trace', 'feed', 'standup', 'signals', 'reads'];
export type SupervisorView = 'wakes' | 'transcript' | 'notes';
export const SUPERVISOR_VIEWS: readonly SupervisorView[] = ['wakes', 'transcript', 'notes'];
export const SUPERVISOR_VIEW_LABEL: Record<SupervisorView, string> = {
  wakes: 'Wakes',
  transcript: 'Transcript',
  notes: 'Notes',
};

/** Where the Orchestrator tab and the goal page's Supervisor tab are: their views, the open cycle and the session read. */
export interface OrchPlace {
  /** The goal the feed is narrowed to, as its issue number, or null for every goal. → docs/spec/06-feed.md#in-the-cockpit */
  feedGoal: number | null;
  orchView: OrchView;
  /** The cycle the Orchestrator tab has open, by id, or null for the newest. */
  orchCycle: string | null;
  /** What the Trace view follows back: `task:<id>`, `decision:<id>` or `pick:<id>`, or null for none. */
  orchTrace: string | null;
  supervisorView: SupervisorView;
  /** The saved session the transcript draws, or null for the one in use. */
  supervisorSession: string | null;
}

export const ORCH_NOWHERE: OrchPlace = {
  feedGoal: null,
  orchView: 'cycles',
  orchCycle: null,
  orchTrace: null,
  supervisorView: 'wakes',
  supervisorSession: null,
};

function choice<T extends string>(value: string | null, choices: readonly T[], fallback: T): T {
  return choices.find((c) => c === value) ?? fallback;
}

export function readOrch(query: URLSearchParams): OrchPlace {
  const goal = Number(query.get('fgoal'));
  return {
    feedGoal: Number.isInteger(goal) && goal > 0 ? goal : null,
    orchView: choice(query.get('ov'), ORCH_VIEWS, 'cycles'),
    orchCycle: query.get('oc') || null,
    orchTrace: query.get('ot') || null,
    supervisorView: choice(query.get('sv'), SUPERVISOR_VIEWS, 'wakes'),
    supervisorSession: query.get('ss') || null,
  };
}

export function writeOrch(query: URLSearchParams, place: OrchPlace): void {
  if (place.feedGoal !== null) query.set('fgoal', String(place.feedGoal));
  if (place.orchView !== 'cycles') query.set('ov', place.orchView);
  if (place.orchCycle !== null) query.set('oc', place.orchCycle);
  if (place.orchTrace !== null) query.set('ot', place.orchTrace);
  if (place.supervisorView !== 'wakes') query.set('sv', place.supervisorView);
  if (place.supervisorSession !== null) query.set('ss', place.supervisorSession);
}
