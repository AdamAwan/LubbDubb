import { goalOfPr } from '../asks/lines.js';
import { issueSubtreeNumber } from '../issueOrigins.js';
import type { AskRow } from '../asks/askRow.js';
import type { FeatureSupervisorStore } from '../store/featureSupervisors.js';
import type { Issue, ListenItem } from '../types.js';

// → docs/spec/needs-you.md#the-feature-chat

export interface ListenSessionInputs {
  /** The standing asks, for the goal an ask item is on. */
  asks: readonly Pick<AskRow, 'id' | 'goalRef' | 'originRef'>[];
  /** What `goalOfPr` reads. */
  prs: Parameters<typeof goalOfPr>[0];
  /** The world baseline's issues, which a feature must be listed in. */
  issues: readonly Pick<Issue, 'number' | 'title'>[];
  features: Pick<FeatureSupervisorStore, 'featureOf' | 'isFeature'>;
}

export interface ListenSession {
  feature: number;
  title: string;
}

function goalOfItem(item: ListenItem, inputs: ListenSessionInputs): number | null {
  if (item.kind === 'goal') return item.goal;
  if (item.kind === 'pr') return issueSubtreeNumber(goalOfPr(inputs.prs, item.number));
  if (item.kind === 'prompt') return null;
  const ask = inputs.asks.find((row) => row.id === item.id);
  if (ask === undefined) return null;
  return issueSubtreeNumber(ask.goalRef) ?? issueSubtreeNumber(ask.originRef);
}

export function listenSession(item: ListenItem, inputs: ListenSessionInputs): ListenSession | null {
  const goal = goalOfItem(item, inputs);
  if (goal === null) return null;
  const feature = inputs.features.isFeature(goal) ? goal : (inputs.features.featureOf(goal)?.feature ?? null);
  if (feature === null) return null;
  const issue = inputs.issues.find((i) => i.number === feature);
  return issue === undefined ? null : { feature, title: `Feature #${feature} · ${issue.title}` };
}
