import type { AskRow } from '../asks/askRow.js';
import { KIND_LABEL } from '../asks/kinds.js';
import { goalIssue, issueAddress } from '../asks/lines.js';
import type { AskInputs } from '../asks/queue.js';
import { issueOriginNumber } from '../issueOrigins.js';
import { parentFeature } from '../supervisor/feature/featureOf.js';

// → docs/spec/tool-channel.md#around-the-ask

/** The feature a goal was last placed under: undefined where never asked, null where it has none. */
type PlacedFeature = (goal: number) => number | null | undefined;

const goalNumber = (ref: string | null): number | null => (ref === null ? null : issueOriginNumber('root', ref));

function featureOfGoal(inputs: AskInputs, goal: number | null, placed: PlacedFeature): number | null {
  if (goal === null) return null;
  const held = placed(goal);
  if (held !== undefined) return held;
  const issue = goalIssue(inputs, `issue:${goal}`);
  return issue === undefined ? null : parentFeature(issue);
}

/** The feature the ask's goal belongs to, and the other standing asks on that goal or that feature. */
export function askAround(inputs: AskInputs, row: AskRow, queue: readonly AskRow[], placed: PlacedFeature) {
  const goal = goalNumber(row.goalRef);
  const feature = featureOfGoal(inputs, goal, placed);
  const featureIssue = feature === null ? undefined : goalIssue(inputs, `issue:${feature}`);
  const related = queue.flatMap((other) => {
    if (other.id === row.id) return [];
    const otherGoal = goalNumber(other.goalRef);
    if (otherGoal === null) return [];
    const sameGoal = otherGoal === goal;
    if (!sameGoal && (feature === null || featureOfGoal(inputs, otherGoal, placed) !== feature)) return [];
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
  return {
    feature:
      feature === null
        ? null
        : {
            number: feature,
            title: featureIssue?.title ?? null,
            url: featureIssue === undefined ? null : (issueAddress(inputs, featureIssue) ?? null),
          },
    related,
  };
}
