import type { SupervisorFeedPage } from '../../../src/wire.js';
import { fixtureSupervisorSection } from '../supervisorFixtures.js';
import { fixtureSignals, fixtureStandups } from './fleetDesk.js';

// → docs/spec/10-development.md#the-hosted-demo

const FEED_ROWS = 200;

function whole(url: URL, name: string, fallback: number): number {
  const value = Number(url.searchParams.get(name));
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function feedPage(now: number, url: URL): SupervisorFeedPage {
  const goal = url.searchParams.has('goal') ? whole(url, 'goal', 0) : null;
  const before = url.searchParams.has('before') ? whole(url, 'before', 0) : null;
  const limit = whole(url, 'limit', FEED_ROWS);
  const rows = fixtureSupervisorSection(now).feed.filter(
    (r) => (goal === null || r.goal === goal) && (before === null || r.id < before),
  );
  return { rows: rows.slice(0, limit), more: rows.length > limit };
}

/** The demo's answer to a GET this module owns, or undefined when the path is not one of them. */
export function fleetReading(now: number, url: URL): unknown {
  switch (url.pathname) {
    case '/api/signals':
      return fixtureSignals(now, whole(url, 'limit', 10));
    case '/api/standups':
      return fixtureStandups(now, whole(url, 'limit', 10));
    case '/api/supervisor/feed':
      return feedPage(now, url);
  }
  return undefined;
}
