import { parseOpen } from '../town/open.js';
import type { Place } from './place.js';

// → docs/spec/robot-town.md#the-page

export const TOWN_NOWHERE: Pick<Place, 'townIsland' | 'townOpen'> = { townIsland: null, townOpen: null };

export function readTown(query: URLSearchParams): Pick<Place, 'townIsland' | 'townOpen'> {
  return { townIsland: query.get('island') || null, townOpen: parseOpen(query.get('town')) };
}

export function writeTown(query: URLSearchParams, place: Place): void {
  if (place.townIsland !== null) query.set('island', place.townIsland);
  if (place.townOpen !== null) query.set('town', place.townOpen);
}
