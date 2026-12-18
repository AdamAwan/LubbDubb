import type { GoalTab } from './goalPage.js';
import type { NeedKind } from './needsYou.js';

// → docs/spec/cockpit.md#an-ask-that-asks-for-work-draws-the-work

/**
 * Which pane an ask belongs to, or null for one that is about the goal as a
 * whole rather than any stage of it. Total over {@link NeedKind}, like the
 * rail's own tables, so a new kind is placed deliberately rather than
 * inheriting whatever the last one meant.
 *
 * Every ask is drawn the same way — a row above the navigation — so what this
 * map decides is the dot: an ask with a pane puts one on that pane's nav entry,
 * and one about the goal as a whole puts none anywhere. The row says there is
 * something; the dot says which stage it is about.
 *
 * It is also what a press on the ask carries with it, so the pane the dot is on
 * and the pane the press lands on cannot disagree.
 * → docs/spec/cockpit.md#an-ask-that-asks-for-work-draws-the-work
 */
export const GOAL_ASK_TAB: Record<NeedKind, GoalTab | null> = {
  assigned: 'plan',
  assign: 'plan',
  bot_pr: 'plan',
  bench: 'plan',
  burn: 'plan',
  escalation: 'plan',
  merge: 'plan',
  describe: 'plan',
  description_wrong: 'plan',
  description_note: 'plan',
  permission: 'plan',
  plan: 'plan',
  amendment: 'plan',
  reply: 'plan',
  validate: 'validate',
  validation_plan: 'validate',
  unwatched: 'watch',
  watch: 'watch',
  watch_reading: 'watch',
  close_out: 'close',
  shortfall: 'close',
  /* About the goal itself, or about the fleet carrying it: neither has a stage
     to be drawn in, so neither carries a dot. */
  config: null,
  config_gap: null,
  dispatch: null,
  intake: null,
  order: null,
  questions: 'discussion',
  findings: 'plan',
  limit: null,
  placement: null,
  profile: null,
  project_pull: null,
  fleet_stall: null,
  recovery: null,
  spot_check: null,
  supply: null,
  upgrade: null,
};
