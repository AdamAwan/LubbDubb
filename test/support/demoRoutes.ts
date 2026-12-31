import { demoAutonomyRoutes } from './demoAutonomy.js';
import { demoDesksRoutes } from './demoDesks.js';
import { demoInboxRoutes } from './demoInbox.js';
import { demoInsightsRoutes } from './demoInsights.js';
import { demoLocalRoutes } from './demoLocal.js';
import { demoPlansRoutes } from './demoPlans.js';
import { demoSearchRoutes } from './demoSearch.js';
import { demoSettingsRoutes } from './demoSettings.js';
import { demoTicketsRoutes } from './demoTickets.js';
import { demoWatchRoutes } from './demoWatch.js';
import { featureReading } from './demo/features.js';
import { fleetReading } from './demo/fleet.js';
import { workReading } from './demo/work.js';

export { demoStory } from './demoStory.js';

// → docs/spec/development.md#the-hosted-demo

/** The demo's answer to one page's read, keyed by exact pathname; built per request so relative times stay fresh. */
export type DemoRoutes = Readonly<Record<string, (url: URL, now: number) => unknown>>;

export const demoRoutes: DemoRoutes = {
  ...demoAutonomyRoutes,
  ...demoDesksRoutes,
  ...demoInboxRoutes,
  ...demoInsightsRoutes,
  ...demoLocalRoutes,
  ...demoPlansRoutes,
  ...demoSearchRoutes,
  ...demoSettingsRoutes,
  ...demoTicketsRoutes,
  ...demoWatchRoutes,
};

const FILING_TARGET = { available: true, reason: null, watchable: false, target: 'AdamAwan/LubbDubb', identity: 'you' };

/** The reads no exact path answers — signals, standups, the feed, the pool, and the per-agent and per-goal pages. */
export function demoReading(url: URL, now: number): unknown {
  if (url.pathname === '/api/issues/filing-target') return FILING_TARGET;
  return fleetReading(now, url) ?? workReading(now, url) ?? featureReading(now, url);
}
