import type { FindingActedPayload, InsightsPagePayload, LabelDecidedPayload } from '../../src/wire.js';
import { authFetch, json, post } from './apiTransport.js';

// → docs/spec/insights.md#the-page

export const insightsApi = {
  getInsights: () => authFetch('/api/insights').then((r) => json<InsightsPagePayload>(r)),
  actOnFinding: (subject: string, action: string) =>
    post<FindingActedPayload>('/api/insights/findings/act', { subject, action }),
  decideLabel: (question: string, name: string, into: string | null) =>
    post<LabelDecidedPayload>(
      '/api/insights/labels/decide',
      into === null ? { question, name, decision: 'approve' } : { question, name, decision: 'reject', into },
    ),
};
