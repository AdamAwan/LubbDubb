import type { CockpitActions } from '../cockpit/actions.js';
import type { NeedRow } from '../view/needsYou.js';
import type { Destination } from '../components/button.js';
import type { SetupCheck } from '../types.js';
import { refLabel } from '../components/refs.js';
import { KIND_TONE, KIND_VERB } from '../view/askKinds.js';
import { classes } from '../components/classes.js';
import { panelUsage } from '../cockpit/usage.js';

// → docs/spec/17-cockpit.md

export { KIND_VERB };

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
  if (fix?.kind === 'sheet') return { usage: panelUsage('setup'), go: () => actions.openPanel('setup') };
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
