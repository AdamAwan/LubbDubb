import type { AskRow } from '../asks/askRow.js';
import { KIND_LABEL } from '../asks/kinds.js';
import { goalIssue, issueAddress } from '../asks/lines.js';
import type { AskInputs } from '../asks/queue.js';
import { issueOriginNumber } from '../issueOrigins.js';
import { parentFeature } from '../supervisor/feature/featureOf.js';

// → docs/spec/tool-channel.md#around-the-ask

/** The feature a goal was last placed under: undefined where never asked, null where it has none. */
type PlacedFeature = (goal: number) => number | null | undefined;

function featureRecord(inputs: AskInputs, feature: number | null) {
  if (feature === null) return null;
  const issue = goalIssue(inputs, `issue:${feature}`);
  return {
    number: feature,
    title: issue?.title ?? null,
    url: (issue && issueAddress(inputs, issue)) ?? null,
  };
}

/** The feature the ask's goal belongs to, and the other standing asks on that goal or that feature. */
export function askAround(inputs: AskInputs, row: AskRow, queue: readonly AskRow[], placed: PlacedFeature) {
  const known = new Map<string, number | null>();
  const featureOf = (ref: string): number | null => {
    const had = known.get(ref);
    if (had !== undefined) return had;
    const goal = issueOriginNumber('root', ref);
    const held = goal === null ? null : placed(goal);
    const issue = held === undefined ? goalIssue(inputs, ref) : undefined;
    const feature = held !== undefined ? held : issue === undefined ? null : parentFeature(issue);
    known.set(ref, feature);
    return feature;
  };
  const feature = row.goalRef === null ? null : featureOf(row.goalRef);
  const related = queue.flatMap((other) => {
    if (other.id === row.id || other.goalRef === null) return [];
    const sameGoal = other.goalRef === row.goalRef;
    if (!sameGoal && (feature === null || featureOf(other.goalRef) !== feature)) return [];
    return [
      {
        id: other.id,
        kind: KIND_LABEL[other.kind],
        title: other.title,
        goalRef: other.goalRef,
        on: sameGoal ? 'goal' : 'feature',
      },
    ];
  });
  return { feature: featureRecord(inputs, feature), related };
}
