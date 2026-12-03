import { projectSignalLines } from '../signals/message.js';
import type { FeedKind, FeedRow, ProjectSignal } from '../types.js';

// → docs/spec/17-standup.md#what-it-is-shown

export const STANDUP_FEED_KINDS: readonly FeedKind[] = ['action', 'asked', 'decided', 'refused', 'error'];
const ROWS_PER_GOAL = 20;

export interface StandupView {
  since: string;
  now: string;
  cause: 'scheduled' | 'asked';
  feed: readonly FeedRow[];
  issueTitle: (n: number) => string | null;
  supervisors: readonly { goal: number; status: string; nextTimerAt: string | null }[];
  running: readonly { origin: string; title: string }[];
  waiting: readonly { origin: string; title: string }[];
  last: { startedAt: string; text: string } | null;
  signals: readonly ProjectSignal[];
}

export function renderStandupMessage(view: StandupView): string {
  const opening =
    view.cause === 'asked'
      ? 'The operator asked for a standup update now.'
      : 'It is time for the daily standup update.';
  const { byGoal, fleet } = splitFeed(view.feed);
  return [
    opening,
    `It covers ${view.since} to ${view.now}.`,
    '',
    '## What each goal’s supervisor did',
    '',
    ...goalLines(byGoal, view),
    '## The fleet (orchestrator)',
    '',
    ...list(fleet.slice(-ROWS_PER_GOAL).map(rowLine), 'Nothing fleet-wide was decided in this span.'),
    '',
    '## Supervisors now',
    '',
    ...list(
      view.supervisors.map(
        (s) =>
          `${goalName(s.goal, view)}: ${s.status}, ${s.nextTimerAt === null ? 'no timer set' : `next look ${s.nextTimerAt}`}`,
      ),
      'None.',
    ),
    '',
    '## Running now',
    '',
    ...list(view.running.map(itemLine), 'Nothing.'),
    '',
    '## Waiting for an agent',
    '',
    ...list(view.waiting.map(itemLine), 'Nothing.'),
    '',
    '## Your last update',
    '',
    ...(view.last === null ? ['- None yet.'] : [`Written ${view.last.startedAt}:`, '', view.last.text]),
    ...projectSignalLines(view.signals, new Date(view.now), 'Write from the record above.'),
    '',
    'Write the update your instructions describe.',
  ].join('\n');
}

function splitFeed(feed: readonly FeedRow[]): { byGoal: Map<number, FeedRow[]>; fleet: FeedRow[] } {
  const byGoal = new Map<number, FeedRow[]>();
  const fleet: FeedRow[] = [];
  for (const row of feed) {
    if (row.goal === null) {
      fleet.push(row);
      continue;
    }
    const rows = byGoal.get(row.goal) ?? [];
    if (rows.length === 0) byGoal.set(row.goal, rows);
    rows.push(row);
  }
  return { byGoal, fleet };
}

function goalLines(byGoal: ReadonlyMap<number, FeedRow[]>, view: StandupView): string[] {
  if (byGoal.size === 0) return ['- No supervisor chose, asked or decided anything in this span.', ''];
  const lines: string[] = [];
  for (const [goal, rows] of [...byGoal].sort((a, b) => a[0] - b[0])) {
    const shown = rows.slice(-ROWS_PER_GOAL);
    lines.push(`### ${goalName(goal, view)}`, '');
    if (shown.length < rows.length) lines.push(`- (${rows.length - shown.length} earlier row(s) left out)`);
    lines.push(...shown.map(rowLine), '');
  }
  return lines;
}

function list(lines: readonly string[], none: string): string[] {
  return lines.length === 0 ? [`- ${none}`] : lines.map((line) => (line.startsWith('- ') ? line : `- ${line}`));
}

function rowLine(row: FeedRow): string {
  return `- ${row.at} [${row.kind}] ${row.text.replace(/\s+/g, ' ').trim()}`;
}

function itemLine(item: { origin: string; title: string }): string {
  return `- \`${item.origin}\` — ${item.title}`;
}

function goalName(goal: number, view: StandupView): string {
  const title = view.issueTitle(goal);
  return title === null ? `Goal #${goal}` : `Goal #${goal}: ${title}`;
}
