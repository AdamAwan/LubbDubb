import type { FeatureProgress, FeatureSummary, OutcomeNode, OutcomesPage } from '../../../src/wire.js';
import { ago } from './fleetClock.js';

// → docs/spec/development.md#the-hosted-demo, docs/spec/cockpit.md#the-feature-page

/** The account the summariser last wrote for Checkout and payments. */
export function checkoutSummary(now: number): FeatureSummary {
  return {
    originRef: 'issue:350',
    headline: 'Payments are a third moved; discount codes wait on one answer from you.',
    standing:
      'The new provider takes card payments behind a flag; the other two parts of the move are queued behind its merge.',
    usable: 'Order confirmations go out through the new email provider in staging.',
    blocked: 'Whether two discount codes can stack on one order.',
    remaining: 'Two more parts of the payment move, discount codes, and knowing when an order stops being cancellable.',
    standingKey: '390:inFlight,376:inFlight,382:fellShort,359:inFlight',
    standingLines: null,
    repeats: 0,
    repeatKeys: [],
    agentId: 'agent-summary-350',
    taskId: 'task-summary-350',
    createdAt: ago(now, 300),
    updatedAt: ago(now, 40),
  };
}

function checkoutProgress(): FeatureProgress {
  return {
    number: 350,
    stories: [
      {
        number: 359,
        title: 'Send order confirmations through the new email provider',
        wave: 0,
        waitsOn: [],
        plan: 'active',
        parts: [
          {
            slug: 'templates',
            title: 'Move the confirmation templates',
            state: 'merged',
            prNumber: 397,
            dependsOn: [],
            visible: null,
            flag: null,
          },
          {
            slug: 'send',
            title: 'Send through the new provider',
            state: 'merged',
            prNumber: 406,
            dependsOn: ['templates'],
            visible: null,
            flag: null,
          },
        ],
        reach: [{ environment: 'staging', status: 'reached', landed: 2, total: 2, unplaced: 0, at: null, opens: [] }],
      },
      {
        number: 382,
        title: 'Let a customer cancel an order before it is dispatched',
        wave: 0,
        waitsOn: [],
        plan: 'active',
        parts: [
          {
            slug: 'button',
            title: 'Cancel button on the order page',
            state: 'merged',
            prNumber: 405,
            dependsOn: [],
            visible: null,
            flag: null,
          },
          {
            slug: 'cutoff',
            title: 'Know when an order stops being cancellable',
            state: 'blocked',
            prNumber: null,
            dependsOn: ['button'],
            visible: null,
            flag: null,
          },
        ],
        reach: [],
      },
      {
        number: 390,
        title: 'Move checkout to the new payment provider',
        wave: 1,
        waitsOn: [359],
        plan: 'active',
        parts: [
          {
            slug: 'cards',
            title: 'Take card payments through the new provider',
            state: 'working',
            prNumber: 413,
            dependsOn: [],
            visible: 'Card payments go through the new provider',
            flag: 'new-payments',
          },
          {
            slug: 'refunds',
            title: 'Refund through the new provider',
            state: 'pending',
            prNumber: 414,
            dependsOn: ['cards'],
            visible: null,
            flag: null,
          },
          {
            slug: 'retire',
            title: 'Retire the old provider',
            state: 'pending',
            prNumber: 431,
            dependsOn: ['refunds'],
            visible: null,
            flag: null,
          },
        ],
        reach: [],
      },
      {
        number: 376,
        title: 'Apply discount codes at checkout',
        wave: 2,
        waitsOn: [390],
        plan: 'active',
        parts: [
          {
            slug: 'codes',
            title: 'A discount code box at checkout',
            state: 'ready',
            prNumber: 409,
            dependsOn: [],
            visible: 'A discount code box at checkout',
            flag: 'discount-codes',
          },
        ],
        reach: [],
      },
    ],
    holds: [
      { cause: 'operator', story: 376, part: 'codes', says: 'waiting on your answer about stacking codes' },
      { cause: 'fleet', story: 382, part: 'cutoff', says: 'capped: no agent free' },
      { cause: 'anotherGoal', story: 376, part: 'codes', says: 'sequenced after #390' },
    ],
    fleet: { cap: 5, running: 5, paused: false, fiveHourUsed: 62, sevenDayUsed: 30 },
    firstVisible: {
      story: 390,
      part: 'cards',
      title: 'Take card payments through the new provider',
      visible: 'Card payments go through the new provider',
      flag: 'new-payments',
      state: 'working',
      ahead: 1,
    },
    noAccount: null,
  };
}

function node(over: Partial<OutcomeNode> & Pick<OutcomeNode, 'id' | 'kind' | 'title'>): OutcomeNode {
  return {
    label: null,
    parents: [],
    tickets: [],
    metric: null,
    status: null,
    link: null,
    updated: null,
    files: 1,
    ...over,
  };
}

function outcomes(now: number): OutcomesPage {
  const nodes = [
    node({
      id: 'o-checkout',
      kind: 'outcome',
      title: 'More customers who reach checkout finish their order',
      metric: { text: 'Checkout completion, 90.2% now; aiming for 94% by March', owner: null, script: null },
    }),
    node({
      id: 'op-declined',
      kind: 'opportunity',
      title: 'A declined card empties the basket, so customers give up',
      parents: [{ id: 'o-checkout', fit: null }],
    }),
    node({
      id: 's-provider',
      kind: 'solution',
      label: 'bet',
      title: 'Move to a provider that retries a soft decline',
      parents: [{ id: 'op-declined', fit: null }],
      tickets: [
        {
          number: 350,
          level: 'Feature',
          title: 'Checkout and payments',
          state: 'open',
          url: null,
          covers: 4,
          module: null,
        },
      ],
      status: 'in build',
    }),
    node({
      id: 'a-soft',
      kind: 'assumption',
      title: 'Most declines at our card step are soft declines',
      parents: [{ id: 's-provider', fit: null }],
      status: 'untested',
    }),
  ];
  return {
    status: 'answered',
    detail: null,
    readAt: ago(now, 30),
    seen: nodes.length,
    dropped: 0,
    nodes,
    trees: [],
    loose: [],
    gaps: [],
  };
}

/** The demo's answer to a feature page read, or undefined when the path is not one of them. */
export function featureReading(now: number, url: URL): unknown {
  if (url.pathname === '/api/outcomes') return outcomes(now);
  if (url.pathname === '/api/features/350/progress') return checkoutProgress();
  return undefined;
}
