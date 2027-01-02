import { INSIGHTS_QUESTIONS, type InsightsKind, type InsightsScope, type Place } from './place.js';

// → docs/spec/cockpit.md#the-address-bar

const INSIGHTS_SCOPES: readonly InsightsScope[] = ['fleet', 'pool'];
const INSIGHTS_KINDS: readonly InsightsKind[] = ['feature', 'bug', 'tech_debt'];

export function readInsights(
  query: URLSearchParams,
): Pick<Place, 'insightsScope' | 'insightsQuestion' | 'insightsKind'> {
  return {
    insightsScope: INSIGHTS_SCOPES.find((s) => s === query.get('scope')) ?? 'fleet',
    insightsQuestion: INSIGHTS_QUESTIONS.find((q) => q === query.get('q')) ?? null,
    insightsKind: INSIGHTS_KINDS.find((k) => k === query.get('kind')) ?? null,
  };
}

export function writeInsights(query: URLSearchParams, place: Place): void {
  if (place.insightsScope !== 'fleet') query.set('scope', place.insightsScope);
  if (place.insightsQuestion !== null) query.set('q', place.insightsQuestion);
  if (place.insightsKind !== null) query.set('kind', place.insightsKind);
}
