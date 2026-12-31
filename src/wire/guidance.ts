import type { Guidance } from '../types.js';

// → docs/spec/guidance.md#in-the-cockpit

export interface GuidancePayload {
  /** Newest first. */
  guidance: Guidance[];
}
