import { labelChoiceSchema, type LabelDeps } from '../insights/labels.js';
import type { SupervisorDeps } from './deps.js';

// → docs/spec/25-insights.md#labels

export function labelDepsOf(deps: Pick<SupervisorDeps, 'store' | 'config'>): LabelDeps {
  return { store: deps.store, projectLabels: deps.config.insights.labels };
}

export function gapSchema(list: string) {
  return labelChoiceSchema(
    'gap',
    list,
    'Required. What was missing, so the question had to reach a person: `{label, line}` with a label from the list, ' +
      'or `{propose: {name, foldsInto, line}}`. `other` is always valid.',
  );
}
