import { openCardLines, type OpenCard } from '../cardNews.js';
import type { ModuleQuestion, SupervisorEvent, SupervisorTimer } from '../../types.js';
import { recommendClause, sourceChangedLines, sourceLines } from '../feature/featureWake.js';
import { eventLines, timerLines } from '../wakeMessage.js';
import { keepToldLines } from '../keepTold.js';
import { DOC_MAX, type ModuleDoc } from './modules.js';

// → docs/spec/module-supervisor.md#the-wake

interface ModuleWakeInput {
  /** When the operator had to step in, for it to explain. → docs/spec/step-ins.md#the-cause */
  stepIns?: readonly string[];
  name: string;
  doc: string;
  document: ModuleDoc;
  features: readonly { feature: number; title: string | null; notes: string }[];
  questions: readonly ModuleQuestion[];
  events: readonly SupervisorEvent[];
  cards: readonly OpenCard[];
  timers: readonly SupervisorTimer[];
  notes: string;
  renewed: boolean;
  sources: { tools: readonly string[]; skill: string } | null;
  /** The module's counts, on the weekly look's wake only. */
  counts?: readonly string[] | null;
}

const RENEWED = [
  '## You are resuming from notes',
  '',
  'This is a fresh session. Your earlier conversation is not loaded: your notes below are what you kept of ' +
    'it. Call module_read before you choose.',
  '',
];

const CLOSING =
  'Answer each open question the module’s conventions settle; pass on the rest with forward_question — an open ' +
  'question left at the end of this turn is passed on for you. Tell a feature where it drifts from the module’s ' +
  'conventions; raise a conflict between features as a card with its source. Keep your notes the decisions not ' +
  'yet in the document, and suggest the document’s new text once one settles. You never dispatch work or choose a ' +
  'goal’s move. Give each choice a one-line reason for the operator, and end your turn.';

function line(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function documentLines(doc: string, document: ModuleDoc): string[] {
  if (document.kind === 'missing')
    return [`\`${doc}\` is not in the repository. Its conventions are only what your notes hold.`];
  if (document.kind === 'unreadable') return [`\`${doc}\` could not be read: ${line(document.why)}`];
  const text = document.text.trim();
  return [
    `As \`${doc}\` reads in the repository now:`,
    '',
    text === '' ? '(the file is empty)' : text,
    ...(document.cut ? ['', `(cut at ${DOC_MAX} characters: module_read, or reading the file, gives the rest.)`] : []),
  ];
}

function featureLines(features: ModuleWakeInput['features']): string[] {
  if (features.length === 0) return ['- None live.'];
  return features.flatMap((f) => {
    const notes = f.notes.trim();
    return [`### #${f.feature} ${f.title ?? '(title unknown)'}`, '', notes === '' ? '(no notes yet)' : notes, ''];
  });
}

function questionLines(questions: readonly ModuleQuestion[]): string[] {
  if (questions.length === 0) return ['- None open.'];
  return questions.map((q) => {
    const from = q.goal === null ? `feature #${q.feature}` : `#${q.goal} via feature #${q.feature}`;
    const options = q.options === null ? '' : ` — options: ${q.options.join(' | ')}`;
    const recommend = recommendClause(q);
    const note = q.note === null ? '' : ` The feature adds: ${line(q.note)}`;
    const waits =
      q.fromWorker !== true
        ? ''
        : ` An agent on #${q.goal ?? q.feature} is stopped until this is answered, and is given your answer as it stands. The issue: ${line(q.situation ?? '')}`;
    return `- Question ${q.id} from ${from}: ${line(q.prompt)}${options}${recommend}. Why it asks: ${line(q.reason)}.${note}${waits}`;
  });
}

export function renderModuleWakeMessage(input: ModuleWakeInput): string {
  const cards = openCardLines(input.cards);
  return [
    `# Wake: module ${input.name}`,
    '',
    ...(input.renewed ? RENEWED : []),
    '## The module’s document',
    '',
    ...documentLines(input.doc, input.document),
    '',
    '## Its features and their notes',
    '',
    ...featureLines(input.features),
    `## What happened (${input.events.length})`,
    '',
    ...eventLines(input.events),
    '',
    ...keepToldLines(input.events, 'module'),
    ...sourceChangedLines(input.events, input.sources !== null, 'module'),
    ...(input.counts ?? []),
    '## Questions put to you',
    '',
    ...questionLines(input.questions),
    '',
    ...(input.stepIns ?? []),
    '## Your cards',
    '',
    ...(cards.length > 0 ? cards : ['- None open.']),
    '',
    '## Your timers',
    '',
    ...timerLines(input.timers),
    '',
    '## Your notes: the module’s decisions not yet in its document',
    '',
    input.notes.trim() === '' ? '(none yet)' : input.notes.trim(),
    '',
    ...(input.sources === null ? [] : sourceLines(input.sources, 'module')),
    CLOSING,
  ].join('\n');
}
