import type { AppState, SupervisorLine } from '../types.js';
import type { GoalPageView, GoalTab, ObligationTab } from './goalPage.js';
import type { GoalStage } from './goalStages.js';

// → docs/spec/17-cockpit.md#the-panes, docs/spec/06-feed.md#in-the-cockpit

/** What the goal page knows of its supervisor. */
export interface GoalSupervision {
  /** The deployment decides with supervisors, so the row carries a Supervisor tab. */
  supervised: boolean;
  /** This goal's supervisor's line, where one has been born. */
  supervisor: SupervisorLine | null;
}

export function goalSupervision(state: AppState, ref: string): GoalSupervision {
  return {
    supervised: state.supervisor?.decider === 'supervisor',
    supervisor: state.supervisor?.supervisors.find((s) => `issue:${s.goal}` === ref) ?? null,
  };
}

/** Whether this deployment draws a pane: `watch` only where an environment watches, `discussion` and `supervisor` only where configured. */
export function paneDrawn(page: GoalPageView, tab: GoalTab): boolean {
  if (tab === 'watch') return page.obligations.watch.length > 0;
  if (tab === 'discussion') return page.discussions;
  if (tab === 'supervisor') return page.supervised;
  return true;
}

export function isObligation(tab: GoalTab): tab is ObligationTab {
  return tab === 'validate' || tab === 'close' || tab === 'watch';
}

export function supervisorStage(line: SupervisorLine | null): GoalStage {
  if (line === null) return { reading: 'not woken yet', tone: 'grey', done: null };
  if (line.failedWakes > 0) return { reading: `${line.failedWakes} failed wake(s)`, tone: 'amber', done: null };
  if (line.status === 'waking') return { reading: 'waking now', tone: 'blue', done: null };
  return { reading: line.pendingPicks > 0 ? `${line.pendingPicks} picked` : 'asleep', tone: 'grey', done: null };
}

/** The environment, or the count of them, a tab is qualified by; null where none carries it. */
export function goalTabCarrier(on: readonly string[]): { text: string; title: string } | null {
  if (on.length === 0) return null;
  return {
    text: on.length === 1 ? (on[0] ?? '') : `${String(on.length)} environments`,
    title: `Carried by ${on.join(' and ')}`,
  };
}
