import type { Finding, InboxDrop } from '../../src/types.js';
import type { InboxPayload, InsightsPagePayload } from '../../src/wire.js';
import type { StandupsPage } from '../../web/src/types.js';

// → docs/spec/10-development.md#the-story-steps

const GOAL = { number: 333, title: 'Let customers save books for later' };
const HOUR = 3_600_000;

type Step = (url: URL, body: unknown, now: number) => unknown;

const PRIYA = 'a1f3';

/** 1 · Inbox: Priya's note sorted onto #333. */
function inbox(url: URL, body: unknown): unknown {
  if (url.pathname !== '/api/inbox') return body;
  const page = body as InboxPayload;
  const drops = page.drops.map((drop): InboxDrop => {
    if (!drop.id.endsWith(PRIYA)) return drop;
    return {
      ...drop,
      status: 'sorted',
      items: [
        {
          id: 'i1',
          kind: 'work',
          title: 'Let a guest save books without an account',
          quote: 'Three customers this morning asked why the Save button vanished after they logged out.',
          home: GOAL.number,
          why: `${GOAL.title} covers signed-in customers only; these three were guests.`,
          state: 'open',
          outcome: null,
          laterId: null,
        },
      ],
    };
  });
  return { ...page, drops };
}

const STANDUP = `**Inkwell Books — standup**

**Shipped since yesterday**
- #${GOAL.number} guests can save books for later: both parts merged and released. The watch read clean for a day; 212 books saved by guests.

**In flight**
- #390 checkout on the new provider: parts 2–4 are open as a stack (#413, #414, #431).

**Needs a person**
- Nothing on #${GOAL.number}: its proof is signed off.`;

/** 10 · Standup: today's update leads with #333. */
function standup(url: URL, body: unknown): unknown {
  if (url.pathname !== '/api/standups') return body;
  const page = body as StandupsPage;
  return { ...page, standups: page.standups.map((s, i) => (i === 0 ? { ...s, text: STANDUP } : s)) };
}

const GAP: Finding = {
  subject: 'gap:requirement',
  goal: null,
  lines: [
    {
      check: 'gap_repeats',
      filedBy: 'lubbdubb',
      filer: null,
      sentence: '2 questions reached you this week for want of the same thing: the support FAQ.',
      detail: 'How long a guest’s saved list lasts · Whether a guest’s list moves into a new account',
      goals: [GOAL.number],
    },
  ],
  cost: { agentMs: 2 * HOUR, costUsd: null, kind: 'parked', note: '2 questions' },
  actions: [
    { id: 'setup:mcp', kind: 'setup', label: 'Connect the support FAQ', goal: null, configTab: 'mcp', ticket: null },
  ],
  acted: null,
};

/** 11 · Insights: the question #333 asked, traced to a source nobody had connected. */
function insights(url: URL, body: unknown): unknown {
  if (url.pathname !== '/api/insights') return body;
  const { page } = body as InsightsPagePayload;
  return { page: { ...page, findings: [GAP, ...page.findings] } };
}

const keep: Step = (_url, body) => body;

const STEPS: readonly Step[] = [inbox, keep, keep, keep, keep, keep, keep, keep, keep, standup, insights];

/** The demo world with #333 at story step `step` (1–11), for the demo video's tour. */
export function demoStory(step: number, url: URL, body: unknown, now: number): unknown {
  const at = STEPS[step - 1];
  return at === undefined ? body : at(url, body, now);
}
