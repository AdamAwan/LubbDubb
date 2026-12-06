import type { LabelQuestion } from '../types.js';

// → docs/spec/25-insights.md#configuration

export interface InsightsPolicy {
  bugLabels: string[];
  techDebtLabels: string[];
  /** A project's labels per question, beyond the core list. → docs/spec/25-insights.md#labels */
  labels: Partial<Record<LabelQuestion, string[]>>;
}

export const DEFAULT_INSIGHTS: InsightsPolicy = {
  bugLabels: ['bug'],
  techDebtLabels: ['tech-debt'],
  labels: {},
};
