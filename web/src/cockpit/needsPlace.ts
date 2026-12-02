import type { Place } from './place.js';

// → docs/spec/11-needs-you.md#where-the-page-is

type NeedsPlace = Pick<Place, 'needsAsk' | 'needsFolded' | 'needsOpen' | 'needsShut'>;

const refs = (value: string | null): string[] =>
  value === null ? [] : [...new Set(value.split(',').map((ref) => ref.trim()))].filter((ref) => ref !== '');

export function readNeeds(query: URLSearchParams): NeedsPlace {
  return {
    needsAsk: query.get('nask') || null,
    needsFolded: query.has('nfold'),
    needsOpen: refs(query.get('nopen')),
    needsShut: refs(query.get('nshut')),
  };
}

export function writeNeeds(query: URLSearchParams, place: NeedsPlace): void {
  if (place.needsAsk !== null) query.set('nask', place.needsAsk);
  if (place.needsFolded) query.set('nfold', '1');
  if (place.needsOpen.length > 0) query.set('nopen', place.needsOpen.join(','));
  if (place.needsShut.length > 0) query.set('nshut', place.needsShut.join(','));
}
