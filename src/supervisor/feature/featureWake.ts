import { openCardLines, type OpenCard } from '../cardNews.js';
import type { FeatureQuestion, Issue, SupervisorEvent, SupervisorTimer } from '../../types.js';
import { agentQuestionLine, eventLines, timerLines } from '../wakeMessage.js';
import { keepToldLines } from '../keepTold.js';

// → docs/spec/feature-supervisor.md#the-wake

const BODY_MAX = 4000;

interface FeatureWakeInput {
  /** When the operator had to step in, for it to explain. → docs/spec/step-ins.md#the-cause */
  stepIns?: readonly string[];
  feature: number;
  issue: Issue | null;
  goals: readonly {
    goal: number;
    title: string | null;
    state: string | null;
    plan?: { text: string; released: boolean } | null;
  }[];
  questions: readonly FeatureQuestion[];
  events: readonly SupervisorEvent[];
  cards: readonly OpenCard[];
  timers: readonly SupervisorTimer[];
  notes: string;
  renewed: boolean;
  /** The project's sources it may read, and the skill that describes them; null where none is shared. */
  sources: { tools: readonly string[]; skill: string } | null;
  /** The module the feature belongs to, where it has a live supervisor. → docs/spec/module-supervisor.md#context-flows-down */
  module?: { name: string; doc: string; notes: string } | null;
  /** The plans and built wholes waiting on its review. → docs/spec/feature-supervisor.md#the-plan */
  reviews?: readonly string[];
}

const RENEWED = [
  '## You are resuming from notes',
  '',
  'This is a fresh session. Your earlier conversation is not loaded: your notes below are what you kept of ' +
    'it. Call feature_read before you choose.',
  '',
];

const CLOSING =
  'Answer each open question you can settle from what the feature holds, quoting what the answer rests on; pass on the rest with ' +
  'forward_question — an open question left at the end of this turn is passed on for you. Keep your notes to ' +
  'what the feature’s ticket does not hold, never a copy of it. Suggest a change to a story only with its source. You never ' +
  'dispatch work or choose a goal’s move. Give each choice a one-line reason for the operator, and end your turn.';

/** What a supervisor above a goal may read of the project's sources, and the privacy rule. → docs/spec/feature-supervisor.md#sources */
export function sourceLines(
  sources: { tools: readonly string[]; skill: string },
  scope: 'feature' | 'module',
): string[] {
  return [
    '## Sources you may read',
    '',
    'The operator has shared these project sources with you, as tools you may call: ' +
      `${sources.tools.map((t) => `\`${t}\``).join(', ')}. Listing a tool is the operator sharing that source; ` +
      'no other tool on its server will run. The `' +
      sources.skill +
      `\` skill says what each source is and how to narrow a query to one ${scope}. Query them when the ${scope} ` +
      `needs it, read only, and only for this ${scope}.`,
    '',
    '- Never copy a person’s details — names, emails, contact details, the text of a private conversation — ' +
      'into your notes or a card.',
    '- Your notes keep your own account of what you read, with a reference to the record, never the record.',
    '- Every card and every suggested change names the source and the record you read.',
    '',
  ];
}

/** What a source_changed event is, where the wake carries one. → docs/spec/signals.md#who-it-wakes */
export function sourceChangedLines(
  events: readonly SupervisorEvent[],
  shared: boolean,
  scope: 'feature' | 'module',
): string[] {
  const n = events.filter((e) => e.kind === 'source_changed').length;
  if (n === 0) return [];
  return [
    '## A source changed',
    '',
    `${n} source_changed event(s) above: the signals turn saw a project source change for your ${scope}, or for ` +
      'everyone. The text is only the headline it kept, a cue; ' +
      (shared
        ? 'query the source with the tools under "Sources you may read" for the rest before you act on it.'
        : 'no source is shared with you to query, so weigh the headline as it is.'),
    '',
  ];
}

/** What a goal_decision asks of the feature: who else needs it. → docs/spec/feature-supervisor.md#decisions-travel-up */
function decisionLines(events: readonly SupervisorEvent[]): string[] {
  const n = events.filter((e) => e.kind === 'goal_decision').length;
  if (n === 0) return [];
  return [
    '## Decide who else needs this',
    '',
    `The operator decided something on a goal under this feature (${n} goal_decision above). You see every goal ` +
      'under it; that goal does not. Decide who else it bears on:',
    '',
    '- Feature-wide: write it into your notes with notes_write, saying which goal it came from and that it is the ' +
      'operator’s word. Every live goal is woken with it, and every part’s builder and reviewer is told your notes. ' +
      'Where it belongs on a story’s ticket, suggest_change as well.',
    '- Some goals: notify_goal each one it bears on.',
    '- Only that goal: nothing — hold, saying so.',
    '',
  ];
}

function moduleLines(module: { name: string; doc: string; notes: string } | null): string[] {
  if (module === null) return [];
  const notes = module.notes.trim();
  return [
    `## Your module: ${module.name}`,
    '',
    `Its conventions are in \`${module.doc}\` in the repository; read it when a requirement touches how the ` +
      'module is built. Its supervisor keeps the decisions not yet in that document as these notes. A question ' +
      'you cannot answer goes to it before the operator.',
    '',
    notes === '' ? '(no notes yet)' : notes,
    '',
  ];
}

function line(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** What an asker would choose, and why, for the wake of the supervisor it asks. */
export function recommendClause(q: { recommend: string | null; recommendWhy: string | null }): string {
  if (q.recommend === null) return '';
  return ` (it would choose ${q.recommend}${q.recommendWhy === null ? '' : `, because ${line(q.recommendWhy)}`})`;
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
    if (q.worker !== null) return agentQuestionLine(q);
    const options = q.options === null ? '' : ` — options: ${q.options.join(' | ')}`;
    const recommend = recommendClause(q);
    const only = q.operatorOnly ? ' Only the operator can settle it: pass it on with your note.' : '';
    return `- Question ${q.id} from #${q.goal}: ${line(q.prompt)}${options}${recommend}. Why it asks: ${line(q.reason)}${only}`;
  });
}

export function renderFeatureWakeMessage(input: FeatureWakeInput): string {
  const goals = input.goals.map(
    (g) =>
      `- #${g.goal} ${g.title ?? '(title unknown)'}${g.state ? ` (${g.state})` : ''}${g.plan ? ` — ${g.plan.text}` : ''}`,
  );
  const cards = openCardLines(input.cards);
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
    ...(input.goals.some((g) => g.plan?.released)
      ? [
          'A released plan is the operator’s word: the workers on its parts are released work. Never ask to stop ' +
            'them, and drop any gate your notes still hold on that goal.',
          '',
        ]
      : []),
    `## What happened (${input.events.length})`,
    '',
    ...eventLines(input.events),
    '',
    ...keepToldLines(input.events, 'feature'),
    ...decisionLines(input.events),
    ...sourceChangedLines(input.events, input.sources !== null, 'feature'),
    '## Questions put to you',
    '',
    ...questionLines(input.questions),
    '',
    ...(input.reviews ?? []),
    ...(input.stepIns ?? []),
    '## Your cards',
    '',
    ...(cards.length > 0 ? cards : ['- None open.']),
    '',
    '## Your timers',
    '',
    ...timerLines(input.timers),
    '',
    '## Your notes: what the ticket does not hold',
    '',
    input.notes.trim() === '' ? '(none yet)' : input.notes.trim(),
    '',
    ...moduleLines(input.module ?? null),
    ...(input.sources === null ? [] : sourceLines(input.sources, 'feature')),
    CLOSING,
  ].join('\n');
}
