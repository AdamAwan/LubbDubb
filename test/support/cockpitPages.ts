const TABS = [
  'home',
  'needs',
  'prs',
  'tickets',
  'features',
  'bots',
  'handled',
  'inbox',
  'errors',
  'insights',
  'pets',
  'town',
  'config',
  'feed',
];

/** Every page of the cockpit, as the query that opens it on the demo. */
export const COCKPIT_PAGES = [
  ...TABS.map((tab) => `?tab=${tab}`),
  '?tab=home&goal=issue:364',
  '?goal=issue:333',
  '?goal=issue:390',
];
