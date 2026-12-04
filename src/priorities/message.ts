import type { AskRow } from '../asks/askRow.js';
import type { QueueItem } from '../dispatcher/dispatcher.js';
import { issueSubtreeNumber } from '../issueOrigins.js';
import { ageText, projectSignalLines } from '../signals/message.js';
import type { OwnerCase, PriorityRanking, ProjectSignal } from '../types.js';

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
  /** The live feature and module supervisors a goal is under, each with its case where it wrote one. */
  owners: (goal: number) => readonly QueueOwner[];
}

export interface QueueOwner {
  label: string;
  case: OwnerCase | null;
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
  lines.push(...caseLines(view));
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
    ...ownerLine(item, view),
  ];
}

function ownersOf(origin: string, view: QueueView): readonly QueueOwner[] {
  const goal = issueSubtreeNumber(origin);
  return goal === null ? [] : view.owners(goal);
}

function ownerLine(item: QueueItem, view: QueueView): string[] {
  const owners = ownersOf(item.origin, view);
  if (owners.length === 0) return [];
  const names = owners.map((o) => (o.case === null ? `${o.label} (no case written)` : o.label));
  return [`   Under: ${names.join('; ')}.`];
}

// → docs/spec/14-priorities.md#the-owners-case
function caseLines(view: QueueView): string[] {
  const cases = new Map<number, { label: string; case: OwnerCase }>();
  for (const item of view.waiting)
    for (const o of ownersOf(item.origin, view)) if (o.case !== null) cases.set(o.case.owner, { ...o, case: o.case });
  if (cases.size === 0) return [];
  const lines = [
    '',
    "## The owners' cases",
    '',
    'Each feature and module above keeps a case for its work. Rank the items under them from these cases, and check',
    'each against the project signals below: where a case calls its work urgent against what the signals show, it',
    'must have named why, and your reason for that item says which you believed.',
  ];
  for (const { label, case: c } of cases.values())
    lines.push('', `### ${label}`, '', `Written ${c.writtenAt} (${ageText(c.writtenAt, view.now)} ago).`, '', c.text);
  return lines;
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
