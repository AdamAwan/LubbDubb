import { homeTab, readStrings, type Place } from './place.js';
import type { ConsoleTab } from './actions.js';

// → docs/spec/needs-you.md#where-the-page-is

type NeedsPlace = Pick<Place, 'needsAsk' | 'needsFolded' | 'needsOpen' | 'needsShut' | 'prsOpen'>;

export function readNeeds(query: URLSearchParams): NeedsPlace {
  return {
    needsAsk: query.get('nask') || null,
    needsFolded: query.has('nfold'),
    needsOpen: readStrings(query.get('nopen')),
    needsShut: readStrings(query.get('nshut')),
    prsOpen: readPrNumber(query.get('popen')),
  };
}

export function writeNeeds(query: URLSearchParams, place: NeedsPlace): void {
  if (place.needsAsk !== null) query.set('nask', place.needsAsk);
  if (place.needsFolded) query.set('nfold', '1');
  if (place.needsOpen.length > 0) query.set('nopen', place.needsOpen.join(','));
  if (place.needsShut.length > 0) query.set('nshut', place.needsShut.join(','));
  if (place.prsOpen !== null) query.set('popen', String(place.prsOpen));
}

function readPrNumber(raw: string | null): number | null {
  const n = Number(raw);
  return raw !== null && Number.isInteger(n) && n > 0 ? n : null;
}

// → docs/spec/needs-you.md#opening-in-place
export function overNeeds(tab: ConsoleTab): Partial<Place> {
  return homeTab(tab) === 'needs' ? { panel: null, agent: null, retro: null, scratchpad: null } : {};
}
