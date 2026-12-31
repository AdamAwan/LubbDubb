import type { StepInsPayload } from '../../src/wire.js';
import { authFetch, json } from './apiTransport.js';

// → docs/spec/step-ins.md#in-the-cockpit

export const stepInsApi = {
  read: () => authFetch('/api/step-ins').then((r) => json<StepInsPayload>(r)),
};
