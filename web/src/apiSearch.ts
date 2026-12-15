import type { SearchPayload } from '../../src/wire.js';
import { authFetch, json } from './apiTransport.js';

// → docs/spec/search.md#the-route

export const searchEverything = (q: string): Promise<SearchPayload> =>
  authFetch(`/api/search?${new URLSearchParams({ q }).toString()}`).then((r) => json<SearchPayload>(r));
