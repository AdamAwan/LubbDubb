import { authFetch, json, post } from './apiTransport.js';
import type { UpstreamSentPayload, UpstreamSuggestionPayload } from './types.js';

// → docs/spec/25-insights.md#raising-it-on-lubbdubb

export const fleetLookApi = {
  lookNow: () => post<{ ok: true }>('/api/insights/look', {}),
  upstreamSuggestion: (subject: string) =>
    authFetch(`/api/insights/upstream?subject=${encodeURIComponent(subject)}`).then((r) =>
      json<UpstreamSuggestionPayload>(r),
    ),
  sendUpstreamSuggestion: (subject: string) => post<UpstreamSentPayload>('/api/insights/upstream', { subject }),
};
