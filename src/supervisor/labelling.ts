import { z } from 'zod';
import { gapChoiceFields, type LabelDeps } from '../insights/labels.js';
import type { SupervisorDeps } from './deps.js';

// → docs/spec/25-insights.md#labels

export function labelDepsOf(deps: Pick<SupervisorDeps, 'store' | 'config'>): LabelDeps {
  return { store: deps.store, projectLabels: deps.config.insights.labels };
}

export function gapSchema(labels: LabelDeps) {
  return z
    .object(gapChoiceFields(labels, false))
    .describe(
      'Required. What was missing, so the question had to reach a person: `{label, line}` with a label from the ' +
        'list, or `{propose: {name, foldsInto, line}}`; `other` is always valid. Add `source` where you can tell ' +
        'where the agent should have been able to read it.',
    );
}
