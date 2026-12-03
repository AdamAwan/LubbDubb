import type { QueueItem } from '../dispatcher/dispatcher.js';
import { issueSubtreeNumber } from '../issueOrigins.js';
import { ageText, isStale } from '../signals/message.js';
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
  lines.push(...signalLines(view));
  lines.push('', 'Answer with the JSON object your instructions describe.');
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

function signalLines(view: QueueView): string[] {
  const stale = view.signals.filter((s) => isStale(s, view.now)).length;
  const lines = [
    '',
    `## Project signals (${view.signals.length}; ${stale} stale)`,
    '',
    `It is ${view.now.toISOString()}.`,
  ];
  if (view.signals.length === 0) lines.push('', '- None stored yet. Weigh the queue on what it shows here.');
  for (const s of view.signals) {
    const state = isStale(s, view.now) ? `**stale** since ${s.freshUntil}` : `fresh until ${s.freshUntil}`;
    lines.push(
      '',
      `### \`${s.name}\``,
      '',
      `Fetched ${s.fetchedAt} (${ageText(s.fetchedAt, view.now)} ago); ${state}.`,
      '',
      s.summary,
    );
  }
  return lines;
}
