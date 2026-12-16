import type { SignalsPage, StandupsPage } from '../../../web/src/types.js';
import { ago } from './fleetClock.js';

// → docs/spec/signals.md, docs/spec/standup.md

export function fixtureSignals(now: number, limit: number): SignalsPage {
  return {
    available: true,
    signals: [
      {
        name: 'weekly-sales',
        summary:
          'Orders were up 11% on the week before (1,284 against 1,157). Fiction led; the three new Le Guin reissues ' +
          'sold 212 between them. Average basket £23.40, flat. Abandoned checkouts rose to 9.8% from 7.1%, almost all ' +
          'at the card step on Tuesday and Wednesday.',
        entries: [
          { feature: null, module: null, summary: 'Orders up 11% week on week; fiction led.' },
          {
            feature: 350,
            module: 'checkout',
            summary: 'Abandoned checkouts rose to 9.8%, nearly all at the card step.',
          },
        ],
        fetchedAt: ago(now, 95),
        freshUntil: ago(now, -24 * 60 + 95),
        refreshId: 'sig-0412',
        stale: false,
        script: null,
      },
      {
        name: 'support-inbox',
        summary:
          '41 tickets open (up from 33). The largest group, 14, is “my card was declined and the basket emptied”. ' +
          'Six ask where a refund went; four ask for a gift card balance check. Median first reply 3h 10m.',
        entries: [
          { feature: 350, module: 'checkout', summary: '14 tickets: card declined and the basket emptied.' },
          { feature: null, module: 'refunds', summary: 'Six ask where a refund went.' },
        ],
        fetchedAt: ago(now, 95),
        freshUntil: ago(now, -6 * 60 + 95),
        refreshId: 'sig-0412',
        stale: false,
        script: null,
      },
      {
        name: 'payment-disputes',
        summary:
          'Two chargebacks this month, both “item not received”, both later delivered. No dispute names a refund. ' +
          'The new provider’s sandbox shows no disputes.',
        entries: [{ feature: null, module: 'payments', summary: 'Two chargebacks, both later delivered.' }],
        fetchedAt: ago(now, 3 * 24 * 60),
        freshUntil: ago(now, 24 * 60),
        refreshId: 'sig-0398',
        stale: true,
        script: null,
      },
      {
        name: 'distributor-feed',
        summary:
          'The nightly stock CSV arrived on time on six of the last seven nights; Sunday’s came at 06:40, after the ' +
          'shop opened. 3,912 rows, 18 ISBNs the catalogue does not hold.',
        entries: [
          { feature: 360, module: 'stock', summary: 'Sunday’s CSV came after the shop opened; 18 unknown ISBNs.' },
        ],
        fetchedAt: ago(now, 10 * 60),
        freshUntil: ago(now, -2 * 60),
        refreshId: 'sig-0409',
        stale: false,
        script: null,
      },
    ],
    refreshes: (
      [
        {
          id: 'sig-0412',
          startedAt: ago(now, 97),
          endedAt: ago(now, 95),
          status: 'ok',
          summary: 'Refreshed weekly-sales and support-inbox for the morning ranking turn.',
          costUsd: 0.21,
          script: null,
        },
        {
          id: 'sig-0410',
          startedAt: ago(now, 6 * 60),
          endedAt: ago(now, 6 * 60 - 1),
          status: 'failed',
          summary: 'The support desk’s export answered 503 twice',
          costUsd: 0.04,
          script: null,
        },
        {
          id: 'sig-0409',
          startedAt: ago(now, 10 * 60 + 2),
          endedAt: ago(now, 10 * 60),
          status: 'ok',
          summary: 'Refreshed distributor-feed for the standup.',
          costUsd: 0.09,
          script: null,
        },
        {
          id: 'sig-0405',
          startedAt: ago(now, 30 * 60),
          endedAt: ago(now, 30 * 60 - 1),
          status: 'limited',
          summary: 'The account hit its five-hour usage limit',
          costUsd: null,
          script: null,
        },
        {
          id: 'sig-0398',
          startedAt: ago(now, 3 * 24 * 60 + 3),
          endedAt: ago(now, 3 * 24 * 60),
          status: 'ok',
          summary: 'Refreshed every signal for the weekly ranking.',
          costUsd: 0.38,
          script: null,
        },
      ] satisfies SignalsPage['refreshes']
    ).slice(0, limit),
  };
}

const TODAY = `**Inkwell Books — standup**

**Shipped since yesterday**
- #410 merged: the homepage shelves now order by last week’s sales (#364). Staging looks right; the watch reads clean.
- #406 merged: the new payment provider’s client is in, behind the flag (#390, part 1 of 6).

**In flight**
- #390 checkout on the new provider: parts 2–4 are open as a stack (#413, #414, #431). #413 is in review with Priya.
- #368 the distributor’s stock feed: both parts open (#435, #436); waiting on CI.
- #412 index author names: CI was red on a flaky search test; an agent is on it.

**Needs a person**
- #395 every refund writes a ledger entry: staging validation wants a tenant with sixty refundable orders.
- #392 gift cards: should a gift card count towards free delivery? Asked in the escalation, no answer yet.

**Signals**: abandoned checkouts are up to 9.8%, nearly all at the card step — the decline path #390 fixes.`;

const YESTERDAY = `**Inkwell Books — standup**

**Shipped since yesterday**
- #405 merged: a customer can cancel an order from the order page (#382).

**In flight**
- #390: the plan was approved, six parts; part 1 (#406) is in review.
- #364: #410 is green and waiting on a review from Tom.

**Needs a person**
- #379 “Make checkout better” is too vague to plan; the supervisor asked what better means.`;

const MONDAY = `**Inkwell Books — standup**

A quiet weekend: nothing merged. The stock importer retried a 404 all of Sunday morning; Priya hot-fixed it on main (a4c71b8).

**In flight**
- #398 halving the book page’s image weight: validated on staging, the post-deploy watch has a day left.`;

export function fixtureStandups(now: number, limit: number): StandupsPage {
  return {
    available: true,
    standups: (
      [
        {
          id: 'su-0031',
          startedAt: ago(now, 75),
          endedAt: ago(now, 73),
          status: 'ok',
          cause: 'scheduled',
          since: ago(now, 24 * 60 + 75),
          text: TODAY,
          why: null,
          costUsd: 0.34,
        },
        {
          id: 'su-0030',
          startedAt: ago(now, 5 * 60),
          endedAt: ago(now, 5 * 60 - 1),
          status: 'limited',
          cause: 'asked',
          since: ago(now, 24 * 60 + 75),
          text: null,
          why: 'the account hit its five-hour usage limit',
          costUsd: null,
        },
        {
          id: 'su-0029',
          startedAt: ago(now, 24 * 60 + 75),
          endedAt: ago(now, 24 * 60 + 72),
          status: 'ok',
          cause: 'scheduled',
          since: ago(now, 48 * 60 + 75),
          text: YESTERDAY,
          why: null,
          costUsd: 0.29,
        },
        {
          id: 'su-0028',
          startedAt: ago(now, 3 * 24 * 60 + 75),
          endedAt: ago(now, 3 * 24 * 60 + 73),
          status: 'ok',
          cause: 'asked',
          since: ago(now, 6 * 24 * 60),
          text: MONDAY,
          why: null,
          costUsd: 0.31,
        },
      ] satisfies StandupsPage['standups']
    ).slice(0, limit),
  };
}
