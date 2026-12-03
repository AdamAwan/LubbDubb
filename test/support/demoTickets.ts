import type { TicketOrder, TicketsPayload, TicketTrackingFilter, WorkRootsPayload } from '../../src/wire.js';
import type { UnrecordedWork } from '../../src/graph/unrecorded.js';
import type { MirroredTicket } from '../../src/store/tickets.js';
import type { WorkNode } from '../../src/types.js';
import { buildTicketPage, NO_FEATURE } from '../../src/tickets/ticketList.js';
import type { DemoRoutes } from './demoRoutes.js';

const REPO = 'https://github.com/example/inkwell-books';
const WATCH = 'lubbdubb-watch';
const HOUR = 60;
const DAY = 24 * HOUR;

const FINDING = { number: 300, title: 'Finding a book' };
const CHECKOUT = { number: 350, title: 'Checkout and payments' };
const OPERATIONS = { number: 360, title: 'Running the shop' };

const FEATURE_SLOTS = new Map([
  [FINDING.number, 0],
  [CHECKOUT.number, 1],
  [OPERATIONS.number, 2],
]);

interface TicketSeed {
  number: number;
  title: string;
  labels?: string[];
  workItemState: string;
  issueType: string;
  parent: { number: number; title: string } | null;
  addedMins: number;
  changedMins: number;
  frozen?: boolean;
  costUsd?: number;
  outcome?: string;
}

const SEEDS: TicketSeed[] = [
  {
    number: 300,
    title: FINDING.title,
    workItemState: 'Active',
    issueType: 'Feature',
    parent: null,
    addedMins: 41 * DAY,
    changedMins: 2 * HOUR,
  },
  {
    number: 331,
    title: 'Suggest titles as the customer types',
    workItemState: 'Closed',
    issueType: 'User Story',
    parent: FINDING,
    addedMins: 38 * DAY,
    changedMins: 6 * DAY,
    frozen: true,
    costUsd: 4.12,
    outcome: 'delivered',
  },
  {
    number: 332,
    title: 'Filter search results by format and price',
    workItemState: 'Active',
    issueType: 'User Story',
    parent: FINDING,
    addedMins: 38 * DAY,
    changedMins: 3 * HOUR,
    costUsd: 2.86,
  },
  {
    number: 333,
    title: 'Let customers save books for later',
    workItemState: 'Active',
    issueType: 'User Story',
    parent: FINDING,
    addedMins: 38 * DAY,
    changedMins: 25,
    costUsd: 1.37,
  },
  {
    number: 388,
    title: 'Search by author as well as title',
    workItemState: 'Active',
    issueType: 'User Story',
    parent: FINDING,
    addedMins: 9 * DAY,
    changedMins: 8,
    costUsd: 6.94,
  },
  {
    number: 350,
    title: CHECKOUT.title,
    workItemState: 'Active',
    issueType: 'Feature',
    parent: null,
    addedMins: 60 * DAY,
    changedMins: 1 * DAY,
  },
  {
    number: 390,
    title: 'Move checkout to the new payment provider',
    workItemState: 'Active',
    issueType: 'User Story',
    parent: CHECKOUT,
    addedMins: 14 * DAY,
    changedMins: 40,
    costUsd: 18.51,
  },
  {
    number: 376,
    title: 'Apply discount codes at checkout',
    labels: ['bug'],
    workItemState: 'Active',
    issueType: 'Bug',
    parent: CHECKOUT,
    addedMins: 21 * DAY,
    changedMins: 55,
    costUsd: 3.2,
  },
  {
    number: 382,
    title: 'Let a customer cancel an order before it is dispatched',
    workItemState: 'New',
    issueType: 'User Story',
    parent: CHECKOUT,
    addedMins: 17 * DAY,
    changedMins: 4 * DAY,
  },
  {
    number: 359,
    title: 'Send order confirmations through the new email provider',
    labels: ['priority:high'],
    workItemState: 'Resolved',
    issueType: 'User Story',
    parent: CHECKOUT,
    addedMins: 30 * DAY,
    changedMins: 2 * DAY,
    costUsd: 7.48,
    outcome: 'delivered',
  },
  {
    number: 360,
    title: OPERATIONS.title,
    workItemState: 'Active',
    issueType: 'Feature',
    parent: null,
    addedMins: 60 * DAY,
    changedMins: 5 * HOUR,
  },
  {
    number: 368,
    title: 'Import the distributor’s nightly stock feed',
    labels: ['priority:high'],
    workItemState: 'Active',
    issueType: 'User Story',
    parent: OPERATIONS,
    addedMins: 19 * DAY,
    changedMins: 35,
    costUsd: 9.73,
  },
  {
    number: 396,
    title: 'Rebuild the admin console header',
    workItemState: 'Active',
    issueType: 'User Story',
    parent: OPERATIONS,
    addedMins: 6 * DAY,
    changedMins: 2 * HOUR,
    costUsd: 2.05,
  },
  {
    number: 364,
    title: 'Order the homepage shelves by last week’s sales',
    workItemState: 'Active',
    issueType: 'User Story',
    parent: OPERATIONS,
    addedMins: 18 * DAY,
    changedMins: 70,
    costUsd: 5.6,
  },
  {
    number: 395,
    title: 'Every refund writes a ledger entry',
    workItemState: 'Closed',
    issueType: 'User Story',
    parent: OPERATIONS,
    addedMins: 26 * DAY,
    changedMins: 3 * DAY,
    frozen: true,
    costUsd: 11.29,
    outcome: 'delivered',
  },
  {
    number: 341,
    title: 'The book page shows the first edition’s cover for a reissue',
    labels: ['bug'],
    workItemState: 'Active',
    issueType: 'Bug',
    parent: null,
    addedMins: 15 * HOUR,
    changedMins: 15,
    costUsd: 0.42,
  },
  {
    number: 345,
    title: 'The stock sync drops its claim when the shop restarts mid-run',
    labels: ['bug'],
    workItemState: 'Resolved',
    issueType: 'Bug',
    parent: null,
    addedMins: 12 * DAY,
    changedMins: 90,
    costUsd: 3.94,
    outcome: 'concluded',
  },
  {
    number: 398,
    title: 'Halve the book page’s image weight',
    workItemState: 'Active',
    issueType: 'User Story',
    parent: null,
    addedMins: 8 * DAY,
    changedMins: 3 * HOUR,
    costUsd: 4.47,
  },
  {
    number: 399,
    title: 'Anonymise customer emails in the analytics export',
    labels: ['priority:high'],
    workItemState: 'Active',
    issueType: 'User Story',
    parent: null,
    addedMins: 5 * DAY,
    changedMins: 4 * HOUR,
    costUsd: 1.18,
  },
  {
    number: 392,
    title: 'Sell and redeem gift cards',
    workItemState: 'New',
    issueType: 'User Story',
    parent: null,
    addedMins: 7 * DAY,
    changedMins: 7 * DAY,
  },
  {
    number: 379,
    title: 'Make checkout better',
    workItemState: 'New',
    issueType: 'User Story',
    parent: null,
    addedMins: 10 * DAY,
    changedMins: 1 * DAY,
    costUsd: 0.31,
    outcome: 'fell short',
  },
  {
    number: 371,
    title: 'Post new five-star reviews to a Slack channel',
    labels: ['idea', 'no-watch'],
    workItemState: 'New',
    issueType: 'User Story',
    parent: null,
    addedMins: 22 * DAY,
    changedMins: 22 * DAY,
  },
  {
    number: 366,
    title: 'Rewrite the shop front in Svelte',
    labels: ['no-watch'],
    workItemState: 'Removed',
    issueType: 'User Story',
    parent: null,
    addedMins: 52 * DAY,
    changedMins: 33 * DAY,
    frozen: true,
    outcome: 'abandoned',
  },
];

function tickets(now: number): MirroredTicket[] {
  const ago = (mins: number) => new Date(now - mins * 60_000).toISOString();
  return SEEDS.map((seed) => {
    const closed = ['Closed', 'Resolved', 'Removed'].includes(seed.workItemState);
    return {
      number: seed.number,
      title: seed.title,
      labels: (seed.labels ?? []).includes('no-watch')
        ? (seed.labels ?? []).filter((l) => l !== 'no-watch')
        : [...(seed.labels ?? []), WATCH],
      state: closed ? 'closed' : 'open',
      workItemState: seed.workItemState,
      url: `${REPO}/issues/${seed.number}`,
      createdAt: ago(seed.addedMins),
      changedAt: ago(seed.changedMins),
      firstSeenAt: ago(seed.addedMins),
      tracking: seed.frozen ? 'frozen' : 'live',
      issueType: seed.issueType,
      parent: seed.parent,
      lastReadAt: ago(2),
    };
  });
}

function oneOf<T extends string>(raw: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.find((a) => a === raw) ?? fallback;
}

function ticketsPayload(url: URL, now: number): TicketsPayload {
  const q = url.searchParams;
  const rawState = q.get('state') ?? 'any';
  let tracking = oneOf<TicketTrackingFilter>(q.get('tracking'), ['any', 'live', 'frozen'], 'live');
  let state = rawState;
  if (rawState === 'open') [tracking, state] = ['live', 'any'];
  if (rawState === 'closed') [tracking, state] = ['frozen', 'any'];
  const rawFeature = q.get('feature');
  const featureNumber = Number(rawFeature);
  const feature =
    rawFeature === NO_FEATURE
      ? NO_FEATURE
      : rawFeature !== null && Number.isInteger(featureNumber) && featureNumber > 0
        ? featureNumber
        : null;
  const costs = new Map(SEEDS.flatMap((s) => (s.costUsd === undefined ? [] : [[s.number, s.costUsd] as const])));
  const outcomes = new Map(SEEDS.flatMap((s) => (s.outcome === undefined ? [] : [[s.number, s.outcome] as const])));
  const page = buildTicketPage({
    items: tickets(now),
    costs,
    outcomes,
    featureSlots: FEATURE_SLOTS,
    pickupStates: ['New', 'Active'],
    watchLabel: WATCH,
    query: {
      watch: oneOf(q.get('watch'), ['any', 'watched', 'unwatched'], 'any'),
      tracking,
      state,
      feature,
      order: oneOf<TicketOrder>(q.get('order'), ['added', 'changed', 'cost'], 'added'),
      cursor: q.get('cursor'),
    },
  });
  return {
    ...page,
    anchorAt: new Date(now - 60 * DAY * 60_000).toISOString(),
    backfilling: false,
    refUrls: Object.fromEntries(page.rows.map((row) => [`issue:${row.number}`, `${REPO}/issues/${row.number}`])),
  };
}

function workRoots(now: number): WorkRootsPayload {
  const ago = (mins: number) => new Date(now - mins * 60_000).toISOString();
  const node = (
    ref: string,
    kind: WorkNode['kind'],
    title: string,
    status: string,
    terminal: boolean,
    firstMins: number,
    lastMins: number,
  ): WorkNode => ({
    ref,
    kind,
    parentRef: null,
    baseRef: null,
    title,
    status,
    terminal,
    provenance: kind === 'pr' ? 'observed' : null,
    firstSeenAt: ago(firstMins),
    lastSeenAt: ago(lastMins),
  });
  const roots: WorkNode[] = [
    node('issue:388', 'issue', 'Search by author as well as title', 'open', false, 9 * DAY, 2),
    node('issue:390', 'issue', 'Move checkout to the new payment provider', 'open', false, 14 * DAY, 2),
    node('issue:368', 'issue', 'Import the distributor’s nightly stock feed', 'open', false, 19 * DAY, 2),
    node('issue:333', 'issue', 'Let customers save books for later', 'open', false, 38 * DAY, 2),
    node(
      'issue:341',
      'issue',
      'The book page shows the first edition’s cover for a reissue',
      'open',
      false,
      15 * HOUR,
      2,
    ),
    node('issue:364', 'issue', 'Order the homepage shelves by last week’s sales', 'open', false, 18 * DAY, 2),
    node('issue:376', 'issue', 'Apply discount codes at checkout', 'open', false, 21 * DAY, 2),
    node('issue:395', 'issue', 'Every refund writes a ledger entry', 'closed', true, 26 * DAY, 3 * DAY),
    node('job:dotenv-v17', 'job', 'Update dependency dotenv to v17', 'dispatched', false, 6 * HOUR, 2),
    node('pr:418', 'pr', 'Update dependency dotenv to v17', 'open', true, 5 * HOUR, 2),
    node(
      'job:vat-band-columns',
      'job',
      'Drop the retired VAT band columns from the seed',
      'dispatched',
      false,
      2 * DAY,
      2,
    ),
    node(
      'job:stock-webhook-spike',
      'job',
      'Spike: replace the nightly stock feed with a webhook',
      'dispatched',
      false,
      4 * DAY,
      30,
    ),
    node('job:shipping-429-retry', 'job', 'Retry the shipping-rate lookup on a 429', 'dispatched', false, 3 * DAY, 2),
    node(
      'job:courier-scrape',
      'job',
      'Scrape the courier’s tracking page for delivery states',
      'cancelled',
      true,
      9 * DAY,
      8 * DAY,
    ),
  ];
  const unrecorded: UnrecordedWork[] = [
    {
      ref: 'job:shipping-429-retry',
      title: 'Retry the shipping-rate lookup on a 429',
      prCount: 1,
      firstSeenAt: ago(3 * DAY),
      filing: null,
      ignored: false,
    },
    {
      ref: 'job:vat-band-columns',
      title: 'Drop the retired VAT band columns from the seed',
      prCount: 1,
      firstSeenAt: ago(2 * DAY),
      filing: 'filing',
      ignored: false,
    },
    {
      ref: 'job:stock-webhook-spike',
      title: 'Spike: replace the nightly stock feed with a webhook',
      prCount: 1,
      firstSeenAt: ago(4 * DAY),
      filing: null,
      ignored: false,
    },
    {
      ref: 'job:dotenv-v17',
      title: 'Update dependency dotenv to v17',
      prCount: 1,
      firstSeenAt: ago(6 * HOUR),
      filing: null,
      ignored: true,
    },
  ];
  const refUrls: Record<string, string> = {};
  for (const ref of roots.map((r) => r.ref)) {
    const [kind, n] = ref.split(':');
    if (kind === 'issue') refUrls[ref] = `${REPO}/issues/${n}`;
    if (kind === 'pr') refUrls[ref] = `${REPO}/pull/${n}`;
  }
  return { roots, unrecorded, refUrls };
}

export const demoTicketsRoutes: DemoRoutes = {
  '/api/tickets': (url, now): TicketsPayload => ticketsPayload(url, now),
  '/api/work': (_url, now): WorkRootsPayload => workRoots(now),
};
