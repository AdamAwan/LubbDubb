import type { AskRow } from '../asks/askRow.js';
import type { QueueItem } from '../dispatcher/dispatcher.js';
import { issueSubtreeNumber } from '../issueOrigins.js';
import { projectSignalLines } from '../signals/message.js';
import type { PriorityRanking, ProjectSignal } from '../types.js';

// → docs/spec/14-priorities.md#what-it-is-shown

export interface QueueView {
  waiting: readonly QueueItem[];
  running: readonly QueueItem[];
  issueTitle: (n: number) => string | null;
  overrideRank: ReadonlyMap<string, number>;
  freeSlots: number;
  cap: number;
  last: PriorityRanking | null;
  why: string;
  signals: readonly ProjectSignal[];
  now: Date;
  asks: readonly AskRow[];
}

export function rankable(items: readonly QueueItem[]): QueueItem[] {
  return items.filter((item) => item.status !== 'dispatching' && item.status !== 'superseded');
}

export function renderQueueMessage(view: QueueView): string {
  const lines = [
    `You were woken because ${view.why}.`,
    '',
    `The fleet runs at most ${view.cap} agent(s); ${view.freeSlots} slot(s) are free now.`,
    '',
    `## The queue (${view.waiting.length}), in the order it stands now`,
    '',
  ];
  view.waiting.forEach((item, i) => lines.push(...itemLines(item, i, view)));
  lines.push('', '## Running now', '');
  if (view.running.length === 0) lines.push('- Nothing.');
  for (const item of view.running) lines.push(`- \`${item.origin}\` — ${item.title}${goalText(item.origin, view)}`);
  lines.push('', '## Your last order', '');
  if (view.last === null || view.last.entries.length === 0) lines.push('- None yet.');
  else {
    lines.push(`Given ${view.last.startedAt}: ${view.last.summary ?? ''}`);
    for (const e of view.last.entries) lines.push(`${e.rank + 1}. \`${e.origin}\` — ${e.reason}`);
  }
  lines.push(...askLines(view.asks));
  lines.push(...projectSignalLines(view.signals, view.now, 'Weigh the queue on what it shows here.'));
  lines.push('', 'Answer with the JSON object your instructions describe.');
  if (view.asks.length > 0) lines.push(...URGENT_ANSWER);
  return lines.join('\n');
}

function itemLines(item: QueueItem, i: number, view: QueueView): string[] {
  const signals = [
    item.expedited === true ? 'the operator flagged its goal a priority' : null,
    view.overrideRank.has(item.origin)
      ? `the operator placed it #${view.overrideRank.get(item.origin)! + 1} in Up next`
      : null,
  ].filter((s): s is string => s !== null);
  return [
    `${i + 1}. \`${item.origin}\` — ${item.title}${goalText(item.origin, view)}`,
    `   rule ${item.rule}; ${item.status === 'waiting' ? 'ready, waiting for a slot' : `held: ${item.status}`}; ${item.reason}`,
    ...(signals.length > 0 ? [`   Operator: ${signals.join('; ')}.`] : []),
  ];
}

function goalText(origin: string, view: QueueView): string {
  const goal = issueSubtreeNumber(origin);
  if (goal === null) return '';
  const title = view.issueTitle(goal);
  return title === null ? ` (goal #${goal})` : ` (goal #${goal}: ${title})`;
}

// → docs/spec/14-priorities.md#urgent-asks
function askLines(asks: readonly AskRow[]): string[] {
  const lines = ['', `## Waiting on the operator (${asks.length})`, ''];
  if (asks.length === 0) lines.push('- Nothing.');
  for (const ask of asks) lines.push(`- \`${ask.id}\` — ${ask.kind}: ${ask.title}`);
  return lines;
}

const URGENT_ANSWER = [
  '',
  'Also add an "urgent" list to that object, naming any ask above the operator should handle before the rest:',
  '`"urgent": [{ "ask": "<the ask id exactly as given>", "reason": "One line on why first" }]`.',
  'An ask is urgent only for exposure: customers are hit by it now, or unverified work is about to reach them',
  'behind a flag. A release date alone never makes it urgent. Most readings name none; then send `"urgent": []`.',
];
