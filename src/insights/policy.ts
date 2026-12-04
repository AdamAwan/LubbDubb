// → docs/spec/25-insights.md#configuration

export interface InsightsPolicy {
  bugLabels: string[];
}

export const DEFAULT_INSIGHTS: InsightsPolicy = {
  bugLabels: ['bug'],
};
