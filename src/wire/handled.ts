import type { HandledAction } from '../types.js';

// → docs/spec/http-api.md, docs/spec/handled.md

export interface HandledPayload {
  actions: HandledAction[];
}
