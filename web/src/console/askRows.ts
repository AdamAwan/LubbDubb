import type { CockpitActions } from '../cockpit/actions.js';
import type { NeedKind, NeedRow } from '../view/needsYou.js';
import type { Destination } from '../components/button.js';
import type { SetupCheck } from '../types.js';
import { refLabel } from '../components/refs.js';
import { KIND_TONE } from '../view/askKinds.js';
import { classes } from '../components/classes.js';

// → docs/spec/17-cockpit.md

/**
 * What the ask wants, as the verb of the press that answers it.
 *
 * The row's own word, never "Open": a page whose asks say *open* and whose panes
 * say *Write the criteria* is a page where the only thing wearing a verb is the
 * thing that is not waiting on anybody. Total over {@link NeedKind}, so a new
 * kind is given one deliberately rather than inheriting a door.
 *
 * It names what happens after the press honestly — the ask opens where it is
 * answered, and an ask that is answered by going somewhere and doing the work
 * says *that*: `validate` is "Run the checks", not "Answer".
 *
 * @public shared with the needs band, which draws the row this labels
 */
export const KIND_VERB: Record<NeedKind, string> = {
  config: 'Fix the config',
  config_gap: 'Fill it in',
  recovery: 'Look',
  escalation: 'Answer',
  permission: 'Allow or deny',
  plan: 'Decide',
  reply: 'Review the draft',
  merge: 'Decide',
  describe: 'Describe it',
  description_wrong: 'Fix it',
  description_note: 'Look',
  shortfall: 'Decide',
  intake: 'Let it in',
  questions: 'Answer them',
  findings: 'Decide',
  profile: 'Answer',
  placement: 'Pick a parent',
  bench: 'Do it',
  close_out: 'Close it out',
  validate: 'Run the checks',
  validation_plan: 'Decide',
  watch: 'Look',
  watch_reading: 'Run it',
  unwatched: 'Look',
  burn: 'Look',
  limit: 'Look',
  supply: 'Top it up',
  dispatch: 'Look',
  assigned: 'Look',
  assign: 'Pick someone',
  bot_pr: 'Decide',
  upgrade: 'Upgrade',
  project_pull: 'Turn it on',
  fleet_stall: 'Look',
};

const PR_ORIGIN = /^pr:(\d+)(?::|$)/;

/**
 * What a row is about, as a ref: its goal when it has one, else the pull request
 * it was raised on. Null only for an ask with neither, which is the one case a
 * surface has nothing true to name.
 *
 * @public shared with the Needs you page, which draws it as a `<Ref/>`
 */
export function subjectRef(row: NeedRow): string | null {
  if (row.goalRef !== null) return row.goalRef;
  const pr = PR_ORIGIN.exec(row.originRef ?? '')?.[1];
  return pr === undefined ? null : `pr:${pr}`;
}

/**
 * {@link subjectRef} in one token — `#12`, or `PR #142` as the ask lines write it.
 *
 * Through `refLabel`, the one function that shortens a ref: this was written
 * three times over, and the fourth surface that wrote it printed a label with no
 * link attached to it.
 *
 * @public shared with the ask panel, which states the same subject in its header
 */
export function subjectLabel(row: NeedRow): string | null {
  const ref = subjectRef(row);
  if (ref === null) return null;
  const pr = PR_ORIGIN.exec(ref);
  return pr ? `PR #${pr[1]}` : refLabel(ref);
}

/** @public shared with the Needs you page */
export const UNNAMED_RUN = 'a run with no task on record';

/**
 * What an ask is holding, worded once. The rail row and the band the row opens
 * both state it, and a count read twice in two sentences is a count the reader
 * has to check against itself.
 *
 * @public shared with GoalPage's needs band
 */
export function holdingLabel(holding: number): string {
  return `holding ${holding} ${holding === 1 ? 'part' : 'parts'}`;
}

export function configDestination(check: SetupCheck, actions: CockpitActions): Destination {
  const fix = check.fix;
  const group = fix?.kind === 'config' || fix?.kind === 'goto' ? fix.group : null;
  return {
    usage: { counted: 'config.view' },
    go: () => actions.openConfig({ configTab: 'values', configGroup: group }),
  };
}

export function rowClass(row: NeedRow, focus: string | null, current: boolean, extra = ''): string {
  const parked = row.group === 'blocking';
  const dim = focus !== null && !current && row.kind !== 'recovery';
  return classes('cn-q', extra, `cn-t-${KIND_TONE[row.kind]}`, parked && 'cn-parked', dim && 'cn-dim');
}
