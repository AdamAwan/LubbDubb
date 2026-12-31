import type { Guidance } from './types.js';
import type { GuidancePayload } from '../../src/wire.js';
import { authFetch, json, post } from './apiTransport.js';

// → docs/spec/guidance.md#in-the-cockpit

export const guidanceApi = {
  read: (goal: number | null) =>
    authFetch(`/api/guidance${goal === null ? '' : `?goal=${goal}`}`).then((r) => json<GuidancePayload>(r)),
  correct: (id: number, correction: string) =>
    post<{ ok: true; guidance: Guidance }>(`/api/guidance/${id}/correct`, { correction }),
};
