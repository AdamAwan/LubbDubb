import type { PriorityRanking } from '../types.js';

// → docs/spec/14-priorities.md#the-record

/** `GET /api/priorities`: the newest rankings, each with its order and reasons. */
export interface PrioritiesPage {
  rankings: PriorityRanking[];
}
