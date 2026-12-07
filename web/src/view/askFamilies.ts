import type { NeedRow } from './needsYou.js';
import type { AskFamily } from '../types.js';
import { FAMILY_ORDER, familyOf } from './askKinds.js';

export { familyOf, type AskFamily };

// → docs/spec/44-needs-you.md#from-the-orchestrator, docs/spec/11-needs-you.md#one-card

export const FAMILY_LABEL: Record<AskFamily, string> = {
  wrong: "Something's wrong",
  questions: 'Questions',
  decisions: 'Decisions',
  work: 'Work to do',
  descriptions: 'Descriptions',
  fleet: 'Fleet and setup',
};

export interface AskFamilyGroup<E = never> {
  family: AskFamily;
  rows: NeedRow[];
  /** What stands in the family from outside the queue: app errors, in `wrong`. */
  extra: readonly E[];
  /** The rows and the extras. */
  size: number;
  now: number;
}

/**
 * The asks by family, in family order; inside a family the queue's own order, then whatever stands in it
 * from outside the queue (`extras`). Empty families are dropped.
 */
export function askFamilies<E = never>(
  rows: readonly NeedRow[],
  extras: Partial<Record<AskFamily, readonly E[]>> = {},
): AskFamilyGroup<E>[] {
  return FAMILY_ORDER.map((family) => {
    const members = rows.filter((row) => familyOf(row.kind) === family);
    const extra = extras[family] ?? [];
    return {
      family,
      rows: members,
      extra,
      size: members.length + extra.length,
      now: members.filter((row) => row.urgency === 'now').length,
    };
  }).filter((group) => group.size > 0);
}
