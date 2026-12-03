import type { FeatureQuestion, Issue, SupervisorEvent, SupervisorTimer } from '../../types.js';
import { eventLines, timerLines } from '../wakeMessage.js';

// → docs/spec/22-feature-supervisor.md#the-wake

const BODY_MAX = 1500;

interface FeatureWakeInput {
  feature: number;
  issue: Issue | null;
  goals: readonly { goal: number; title: string | null; state: string | null }[];
  questions: readonly FeatureQuestion[];
  events: readonly SupervisorEvent[];
  cards: readonly { id: string; prompt: string }[];
  timers: readonly SupervisorTimer[];
  notes: string;
  renewed: boolean;
}

const RENEWED = [
  '## You are resuming from notes',
  '',
  'This is a fresh session. Your earlier conversation is not loaded: your notes below are what you kept of ' +
    'it. Call feature_read before you choose.',
  '',
];

const CLOSING =
  'Answer each open question you can settle from what the feature holds; pass on the rest with ' +
  'forward_question — an open question left at the end of this turn is passed on for you. Keep your notes ' +
  'the feature’s current requirements and why. Suggest a change to a story only with its source. You never ' +
  'dispatch work or choose a goal’s move. Give each choice a one-line reason for the operator, and end your turn.';

function line(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function featureLines(feature: number, issue: Issue | null): string[] {
  if (issue === null) return [`- #${feature}: not in the tracker's current reading.`];
  const body = issue.body.trim();
  return [
    `- #${feature} ${issue.title} (${issue.state})`,
    '',
    body === '' ? '(no description)' : body.length > BODY_MAX ? `${body.slice(0, BODY_MAX)}…` : body,
  ];
}

function questionLines(questions: readonly FeatureQuestion[]): string[] {
  if (questions.length === 0) return ['- None open.'];
  return questions.map((q) => {
    const options = q.options === null ? '' : ` — options: ${q.options.join(' | ')}`;
    const recommend = q.recommend === null ? '' : ` (it would choose ${q.recommend})`;
    return `- Question ${q.id} from #${q.goal}: ${line(q.prompt)}${options}${recommend}. Why it asks: ${line(q.reason)}`;
  });
}

export function renderFeatureWakeMessage(input: FeatureWakeInput): string {
  const goals = input.goals.map((g) => `- #${g.goal} ${g.title ?? '(title unknown)'}${g.state ? ` (${g.state})` : ''}`);
  const cards = input.cards.map(
    (c) => `- Card ${c.id} to the operator, unanswered: ${line(c.prompt.split('\n')[0] ?? '')}`,
  );
  return [
    `# Wake: feature #${input.feature}`,
    '',
    ...(input.renewed ? RENEWED : []),
    '## The feature',
    '',
    ...featureLines(input.feature, input.issue),
    '',
    '## Its goals',
    '',
    ...(goals.length > 0 ? goals : ['- None live.']),
    '',
    `## What happened (${input.events.length})`,
    '',
    ...eventLines(input.events),
    '',
    '## Questions put to you',
    '',
    ...questionLines(input.questions),
    '',
    '## Your cards',
    '',
    ...(cards.length > 0 ? cards : ['- None open.']),
    '',
    '## Your timers',
    '',
    ...timerLines(input.timers),
    '',
    '## Your notes: the feature’s requirements and why',
    '',
    input.notes.trim() === '' ? '(none yet)' : input.notes.trim(),
    '',
    CLOSING,
  ].join('\n');
}
