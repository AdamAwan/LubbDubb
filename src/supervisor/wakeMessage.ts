import type { MenuItem, SupervisorEvent, SupervisorPick, SupervisorTimer } from '../types.js';

// → docs/spec/02-supervisor.md#the-wake

const PAYLOAD_MAX = 400;
const FEED_EVENT_MAX = 80;

interface WakeCard {
  id: string;
  prompt: string;
}

interface WakeMessageInput {
  goal: number;
  events: readonly SupervisorEvent[];
  menu: readonly MenuItem[];
  picks: readonly SupervisorPick[];
  cards: readonly WakeCard[];
  timers: readonly SupervisorTimer[];
  notes: string;
  renewed: boolean;
}

function compactPayload(payload: Record<string, unknown>): string {
  if (Object.keys(payload).length === 0) return '';
  const json = JSON.stringify(payload);
  return json.length > PAYLOAD_MAX ? `${json.slice(0, PAYLOAD_MAX)}…` : json;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function eventLines(events: readonly SupervisorEvent[]): string[] {
  if (events.length === 0) return ['- Nothing new: you were woken to look again.'];
  return events.map((e) => {
    const payload = compactPayload(e.payload);
    return `- [${e.kind}] ${oneLine(e.summary)}${payload ? ` — ${payload}` : ''}`;
  });
}

function menuLines(menu: readonly MenuItem[]): string[] {
  if (menu.length === 0) return ['- Nothing is on offer from the rules right now.'];
  return menu.map((m) => `- \`${m.key}\` (${m.rule}) — ${oneLine(m.summary)}`);
}

function pickLines(picks: readonly SupervisorPick[], cards: readonly WakeCard[]): string[] {
  const lines = [
    ...picks.map(
      (p) => `- Pick ${p.id}: ${p.key === null ? 'a move of your own' : `\`${p.key}\``} — ${oneLine(p.reason)}`,
    ),
    ...cards.map((c) => `- Card ${c.id} to the operator, unanswered: ${oneLine(c.prompt)}`),
  ];
  return lines.length > 0 ? lines : ['- Nothing.'];
}

function timerLines(timers: readonly SupervisorTimer[]): string[] {
  if (timers.length === 0) return ['- None set.'];
  return timers.map((t) => `- Due ${t.dueAt}: ${oneLine(t.note)}`);
}

const RENEWED = [
  '## You are resuming from notes',
  '',
  'This is a fresh session for a goal you have supervised before. Your earlier conversation is not loaded: ' +
    'your notes below are what you kept of it. Call goal_read before you choose, and rewrite your notes ' +
    'before you end this turn if anything in them is out of date.',
  '',
];

export function renderWakeMessage(input: WakeMessageInput): string {
  return [
    `# Wake: #${input.goal}`,
    '',
    ...(input.renewed ? RENEWED : []),
    `## What happened (${input.events.length})`,
    '',
    ...eventLines(input.events),
    '',
    '## Moves on offer',
    '',
    ...menuLines(input.menu),
    '',
    '## Already chosen and waiting',
    '',
    ...pickLines(input.picks, input.cards),
    '',
    '## Your timers',
    '',
    ...timerLines(input.timers),
    '',
    '## Your notes',
    '',
    input.notes.trim() === '' ? '(none yet)' : input.notes.trim(),
    '',
    'Choose, with a reason for each choice, and end your turn.',
  ].join('\n');
}

export function eventsInBrief(events: readonly SupervisorEvent[]): string {
  if (events.length === 0) return 'to look again';
  return events
    .map((e) => {
      const line = `${e.kind}: ${oneLine(e.summary)}`;
      return line.length > FEED_EVENT_MAX ? `${line.slice(0, FEED_EVENT_MAX - 1)}…` : line;
    })
    .join('; ');
}
