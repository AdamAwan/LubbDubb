import type { OutcomesPage } from '../../src/wire.js';
import { authFetch, json, post } from './apiTransport.js';

// → docs/spec/outcomes.md#in-the-cockpit

export const getOutcomes = (): Promise<OutcomesPage> => authFetch('/api/outcomes').then((r) => json<OutcomesPage>(r));

export const readOutcomesNow = (): Promise<OutcomesPage> => post<OutcomesPage>('/api/outcomes/read');
