import { demoDesksRoutes } from './demoDesks.js';
import { demoInboxRoutes } from './demoInbox.js';
import { demoInsightsRoutes } from './demoInsights.js';
import { demoSettingsRoutes } from './demoSettings.js';
import { demoTicketsRoutes } from './demoTickets.js';

// → docs/spec/10-development.md#the-hosted-demo

/** The demo's answer to one page's read, keyed by exact pathname; built per request so relative times stay fresh. */
export type DemoRoutes = Readonly<Record<string, (url: URL, now: number) => unknown>>;

export const demoRoutes: DemoRoutes = {
  ...demoDesksRoutes,
  ...demoInboxRoutes,
  ...demoInsightsRoutes,
  ...demoSettingsRoutes,
  ...demoTicketsRoutes,
};
