import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { readSearchInputs, searchRecords } from '../../search/records.js';
import { runSearch } from '../../search/search.js';
import type { SearchPayload } from '../../wire.js';
import { checked } from '../validation.js';
import type { RouteContext } from './context.js';

// → docs/spec/search.md#the-route

const SearchQuery = z.object({
  q: z
    .string({ error: 'q must be the text to search for' })
    .trim()
    .min(1, 'q must be the text to search for')
    .max(200, 'q must be at most 200 characters'),
});

const SEARCH_RATE_LIMIT = { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } };

export function register(app: FastifyInstance, { system }: RouteContext): void {
  app.get(
    '/api/search',
    SEARCH_RATE_LIMIT,
    checked({ query: SearchQuery }, ({ query }) => {
      const found = runSearch(searchRecords(readSearchInputs(system.store)), query.q);
      const refUrls: Record<string, string> = {};
      for (const ref of new Set(found.groups.flatMap((group) => [group.ref, ...group.hits.map((hit) => hit.ref)]))) {
        const url = ref === null ? null : system.connector.resolveRefUrl(ref);
        if (ref !== null && url !== null) refUrls[ref] = url;
      }
      return { ...found, refUrls } satisfies SearchPayload;
    }),
  );
}
