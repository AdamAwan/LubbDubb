import type {
  LocalQueueCaptureView,
  LocalQueueEntryView,
  LocalQueuePayload,
  LocalQueueRunningView,
} from '../../src/wire.js';
import type { DemoRoutes } from './demoRoutes.js';

// → docs/spec/development.md#the-hosted-demo

const MIN = 60_000;

const ago = (now: number, mins: number): string => new Date(now - mins * MIN).toISOString();

/** A drawn screenshot of the Inkwell Books shop, so the demo's gallery has something to show without files. */
function shot(heading: string, lines: readonly string[], mark: string): string {
  const rows = lines
    .map(
      (line, i) =>
        `<rect x='40' y='${160 + i * 74}' width='560' height='58' rx='8' fill='#f4efe6'/>` +
        `<text x='60' y='${199 + i * 74}' font-size='30' fill='#3a2f25'>${line}</text>`,
    )
    .join('');
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='640' height='400' font-family='Georgia,serif'>` +
    `<rect width='640' height='400' fill='#fffaf2'/><rect width='640' height='60' fill='#5b3a29'/>` +
    `<text x='24' y='40' font-size='28' fill='#fffaf2'>Inkwell Books</text>` +
    `<text x='40' y='118' font-size='42' fill='#3a2f25'>${heading}</text>${rows}` +
    `<rect x='470' y='90' width='130' height='40' rx='20' fill='#2f7d4f'/>` +
    `<text x='535' y='117' font-size='18' fill='#fff' text-anchor='middle'>${mark}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function capture(item: string, name: string, url: string): LocalQueueCaptureView {
  return { name: `${item}/${name}`, kind: 'image', item, url };
}

/** The three screenshots #333's local run saved: a guest saves a book, signs up, and finds it. */
export const GUEST_SAVE_CAPTURES: readonly LocalQueueCaptureView[] = [
  capture('guest-save', '1-saved-as-guest.png', shot('The Night Circus', ['Saved for later ✓'], 'Guest')),
  capture('guest-save', '2-signed-up.png', shot('Welcome, Ada', ['Account created'], 'Signed up')),
  capture('guest-save', '3-list-moved.png', shot('Saved for later', ['The Night Circus', '1 book'], 'On the list')),
];

type Entry = Omit<LocalQueueEntryView, 'captures' | 'title'> & { title: string };

function entry(over: Partial<Entry> & Pick<Entry, 'id' | 'goal' | 'title' | 'why' | 'ref'>, now: number): Entry {
  return {
    kind: 'test',
    items: [],
    askedBy: 'supervisor',
    position: 0,
    orderReason: null,
    status: 'queued',
    commit: null,
    head: null,
    integration: null,
    kills: 0,
    steps: [],
    requestedAt: ago(now, 40),
    startedAt: null,
    dispatchedAt: null,
    endedAt: null,
    endReason: null,
    limit: null,
    runId: null,
    show: null,
    ...over,
  };
}

/** The Local tab: one run on this machine, two waiting in the environment supervisor's order, and what ran before. */
export function demoLocalQueue(now: number, running: LocalQueueRunningView | null = null): LocalQueuePayload {
  const checkout = entry(
    {
      id: 'lq-390',
      goal: 390,
      title: 'Move checkout to the new payment provider',
      why: 'Refunds part is up for review; run the refund flow end to end',
      ref: 'issue/390/refunds',
      orderReason: 'A customer escalation is waiting on refunds',
    },
    now,
  );
  const runningCheckout: LocalQueueRunningView = {
    ...checkout,
    status: 'running',
    commit: '7c41e9a2b0',
    head: '3fa8d1c4e2',
    integration: 'b91e07d5aa',
    startedAt: ago(now, 4),
    dispatchedAt: ago(now, 4),
    runId: 'run-390',
    steps: [
      { name: 'Check out', at: ago(now, 4), detail: null },
      { name: 'App answering', at: ago(now, 3), detail: null },
      { name: 'Signed in', at: ago(now, 2), detail: null },
      { name: 'Driving the plan', at: ago(now, 1), detail: 'refund a paid order and read the receipt' },
    ],
    captures: [],
    answering: true,
    freeAtStart: true,
    costUsd: 0.62,
    turns: 14,
  };
  const now390 = running === null;
  const queued: LocalQueueEntryView[] = [
    ...(now390 ? [] : [{ ...checkout, position: 1, captures: [] }]),
    {
      ...entry(
        {
          id: 'lq-368',
          goal: 368,
          title: 'Import the distributor’s nightly stock feed',
          why: 'Merged yesterday; its local item has no passing reading yet',
          ref: 'main',
          askedBy: 'harness',
          orderReason: 'Merged and nobody is waiting on it, so it goes after review work',
          requestedAt: ago(now, 90),
        },
        now,
      ),
      position: now390 ? 1 : 2,
      captures: [],
    },
  ];
  return {
    on: true,
    paused: false,
    url: 'http://localhost:3000',
    limits: { startLimitMs: 5 * MIN, runLimitMs: 30 * MIN, stallLimitMs: 8 * MIN },
    running: running ?? runningCheckout,
    held: null,
    queued,
    recent: [
      {
        ...entry(
          {
            id: 'lq-382',
            goal: 382,
            title: 'Let a customer cancel an order before it is dispatched',
            why: 'Cancel button on the order page',
            ref: 'issue/382/cancel',
            status: 'passed',
            endedAt: ago(now, 55),
            endReason: 'Cancelled an order and saw the refund; 2 items passed',
          },
          now,
        ),
        captures: [],
      },
      {
        ...entry(
          {
            id: 'lq-396',
            goal: 396,
            title: 'Rebuild the admin console header',
            why: 'Header bar on every admin page',
            ref: 'feature/admin-header-bar',
            status: 'killed',
            kills: 1,
            limit: 'start',
            endedAt: ago(now, 120),
            endReason: 'The app never answered',
          },
          now,
        ),
        captures: [],
      },
    ],
    supervisor: {
      notes:
        'Refunds first: Priya’s customer is waiting on them. The admin header was killed at start; the seed script looks slow, not the code.',
      cards: [],
    },
  };
}

export const demoLocalRoutes: DemoRoutes = {
  '/api/local-queue': (_url, now) => demoLocalQueue(now),
};
