import type {
  FeatureQuestion,
  MenuItem,
  ModuleQuestion,
  SupervisorEvent,
  SupervisorPick,
  SupervisorTimer,
  SendBack,
} from '../types.js';
import type { Decline } from './declines.js';
import { cardNewsNote, type OpenCard } from './cardNews.js';
import { briefLines, type GoalBrief } from './goalBrief.js';
import { keepToldLines } from './keepTold.js';
import { CARD_CHECK } from '../plans/planCard.js';
import type { SlotReading } from '../worktree/slots.js';

// → docs/spec/supervisor.md#the-wake

const PAYLOAD_MAX = 400;
const FEED_EVENT_MAX = 80;

interface WakeCard extends OpenCard {
  /** The card's mark; a kind outside `OWN_CARD_KINDS` was raised by the harness, not by this supervisor. */
  kind?: string;
}

const OWN_CARD_KINDS: ReadonlySet<string> = new Set([
  'card',
  'conversation_fallback',
  'proof_plan',
  'story_change',
  'doc_change',
]);

interface WakeMessageInput {
  goal: number;
  /** The feature the goal belongs to: its ticket and its supervisor's notes. → docs/spec/feature-supervisor.md#the-record-and-the-notes */
  feature?: FeatureContext | null;
  questions?: readonly FeatureQuestion[];
  /** What its agents asked, where no feature's supervisor is above the goal to ask first. → docs/spec/guidance.md#an-agents-question */
  agentQuestions?: readonly FeatureQuestion[];
  /** Its questions its feature passed up to the feature's module. → docs/spec/module-supervisor.md#questions */
  passedUp?: readonly ModuleQuestion[];
  brief: GoalBrief;
  events: readonly SupervisorEvent[];
  menu: readonly MenuItem[];
  picks: readonly SupervisorPick[];
  /** The goal's plan proposal on the operator's card that its supervisor has not yet signed off. */
  signoff?: { proposal: string; plan: readonly string[] } | null;
  cards: readonly WakeCard[];
  /** The worktree pool as the wake started; null where it could not be read. */
  slots?: SlotReading | null;
  /** Its asks of the operator its last wake made and had refused, so nothing was asked. */
  refusedAsks?: readonly string[];
  timers: readonly SupervisorTimer[];
  notes: string;
  renewed: boolean;
  /** The session already holds an earlier wake of this one, so what only changes with an event is not sent again. */
  resumed?: boolean;
  /** Its send-backs no label says the reason for yet, and the list to label them from. → docs/spec/insights.md#labels */
  unlabelled?: { sendBacks: readonly SendBack[]; labels: string };
  /** Its declined plans no gap label says what was missing for yet. → docs/spec/insights.md#from-a-declined-plan */
  declines?: { declines: readonly Decline[]; labels: string };
  /** When the operator had to step in, for it to explain. → docs/spec/step-ins.md#the-cause */
  stepIns?: readonly string[];
}

const HELD_MEANS: Record<string, string> = {
  cooldown: 'tried recently; it waits out its cooldown',
  capped: 'its attempts are spent',
  unapproved: "it waits on the operator's approval of the plan",
  superseded: 'another move for this goal has to come first',
  sequenced: 'it waits on an earlier part or story',
  questions: 'it waits on open questions to the operator',
  briefing: 'its feature’s supervisor is briefing the planner first',
  review: 'it waits on your review decisions across the goal’s pull requests: call review_decide',
};

function only(payload: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(
    keys.filter((k) => payload[k] !== undefined && payload[k] !== null).map((k) => [k, payload[k]]),
  );
}

/** Only what an event's summary does not already say; the menu has its own section. */
function eventPayload(event: SupervisorEvent): Record<string, unknown> {
  const p = event.payload;
  switch (event.kind) {
    case 'goal_opened':
    case 'menu_changed':
      return {};
    case 'move_outcome':
      return only(p, ['detail']);
    case 'agent_finished':
      return only(p, ['rule', 'by', 'conclusion']);
    case 'operator_answered':
      return only(p, ['kind', 'response', 'text', 'note', 'status']);
    default:
      return p;
  }
}

function compactPayload(payload: Record<string, unknown>): string {
  if (Object.keys(payload).length === 0) return '';
  const json = JSON.stringify(payload);
  return json.length > PAYLOAD_MAX ? `${json.slice(0, PAYLOAD_MAX)}…` : json;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function unheld(summary: string): string {
  return oneLine(summary).replace(/ \(held: [^)]*\)$/, '');
}

export function eventLines(events: readonly SupervisorEvent[]): string[] {
  if (events.length === 0) return ['- Nothing new: you were woken to look again.'];
  return events.map((e) => {
    const payload = compactPayload(eventPayload(e));
    return `- [${e.kind}] ${oneLine(e.summary)}${payload ? ` — ${payload}` : ''}`;
  });
}

function menuLines(menu: readonly MenuItem[]): string[] {
  if (menu.length === 0)
    return ['- Nothing is offered by the rules right now: hold, or make a move of your own if one is needed.'];
  const ready = menu.filter((m) => m.held === undefined);
  const held = menu.filter((m) => m.held !== undefined);
  const lines =
    ready.length === 0 ? ['- Nothing can run now.'] : ready.map((m) => `- \`${m.key}\` — ${unheld(m.summary)}`);
  if (held.length === 0) return lines;
  return [
    ...lines,
    '',
    'Offered but held — picking one only queues it until the hold lifts:',
    '',
    ...held.map((m) => `- \`${m.key}\` — ${unheld(m.summary)} — held: ${HELD_MEANS[m.held ?? ''] ?? m.held}`),
  ];
}

function cardLine(card: WakeCard): string {
  if (card.kind === undefined || OWN_CARD_KINDS.has(card.kind))
    return `- Card ${card.id} you raised to the operator, unanswered: ${oneLine(card.prompt)}${cardNewsNote(card)}`;
  return `- Card ${card.id} raised by the harness (${card.kind}), not by you — it asks nothing on your behalf: ${oneLine(card.prompt)}`;
}

function pickLines(
  picks: readonly SupervisorPick[],
  cards: readonly WakeCard[],
  questions: readonly FeatureQuestion[],
  passedUp: readonly ModuleQuestion[],
  refusedAsks: readonly string[],
): string[] {
  const lines = [
    ...refusedAsks.map(
      (r) => `- Not asked: your last wake's ask was refused, so the operator has seen nothing of it — ${oneLine(r)}`,
    ),
    ...picks.map(
      (p) => `- Pick ${p.id}: ${p.key === null ? 'a move of your own' : `\`${p.key}\``} — ${oneLine(p.reason)}`,
    ),
    ...cards.map(cardLine),
    ...questions.map((q) => `- Question ${q.id} to feature #${q.feature}, unanswered: ${oneLine(q.prompt)}`),
    ...passedUp.map(
      (q) => `- Question passed up by feature #${q.feature} to its module, unanswered: ${oneLine(q.prompt)}`,
    ),
  ];
  return lines.length > 0 ? lines : ['- Nothing.'];
}

function slotSection(slots: SlotReading | null, wanted: boolean): string[] {
  if (slots === null || !wanted) return [];
  return [
    '## Worktree slots, read as this wake started',
    '',
    slots.free
      ? '- A move whose branch is in no slot would get one now.'
      : '- No slot would be free now for a move whose branch is in no slot: it waits for one.',
    ...slots.slots.map((s) => `- ${s.name}${s.branch === null ? '' : ` on ${s.branch}`}: ${s.state}`),
    '',
    'A move on a branch already in a slot uses that slot. Trust this over a slot refusal you saw in an earlier ' +
      'wake: the pool changes without telling you, and a hold for a slot that is now free waits on nothing.',
    '',
  ];
}

export function timerLines(timers: readonly SupervisorTimer[]): string[] {
  if (timers.length === 0) return ['- None set.'];
  return timers.map((t) => `- Due ${t.dueAt}: ${oneLine(t.note)}`);
}

interface FeatureContext {
  feature: number;
  ticket: { title: string; body: string } | null;
  notes: string;
  /** What it told this goal's planner. → docs/spec/feature-supervisor.md#the-brief */
  brief?: string | null;
}

const TICKET_MAX = 3000;

function ticketLines(ticket: FeatureContext['ticket']): string[] {
  if (ticket === null) return ['(not in the tracker’s current reading)'];
  const body = ticket.body.trim();
  return [
    ticket.title,
    '',
    body === '' ? '(no description)' : body.length > TICKET_MAX ? `${body.slice(0, TICKET_MAX)}…` : body,
  ];
}

function featureSection(feature: FeatureContext | null, unchanged: boolean): string[] {
  if (feature === null) return [];
  if (unchanged)
    return [
      `## Your feature: #${feature.feature}${feature.ticket === null ? '' : ` "${feature.ticket.title}"`}`,
      '',
      'Its ticket and its supervisor’s notes are as this session last showed them; a change to either arrives ' +
        'as a `feature_note` event.',
      '',
    ];
  const notes = feature.notes.trim();
  return [
    `## Your feature: #${feature.feature}`,
    '',
    'Its ticket is the record of what the feature is and why; its supervisor’s notes hold what the ticket does ' +
      'not say yet. Hold your goal to both; a question you would put to the operator goes to it first.',
    '',
    '### The ticket',
    '',
    ...ticketLines(feature.ticket),
    '',
    '### Its supervisor’s notes',
    '',
    notes === '' ? '(no notes yet)' : notes,
    '',
    ...(feature.brief ? ['### Its brief for this goal', '', feature.brief, ''] : []),
  ];
}

function sendBackSection(unlabelled: WakeMessageInput['unlabelled']): string[] {
  if (unlabelled === undefined || unlabelled.sendBacks.length === 0) return [];
  return [
    `## Send-backs to label (${unlabelled.sendBacks.length})`,
    '',
    'Your goal’s work came back for more. Say why with label_send_back, one call each: a label from ' +
      `${unlabelled.labels}, with one line saying what happened.`,
    '',
    ...unlabelled.sendBacks.map(
      (s) => `- send-back ${s.id}: ${s.kind} at ${s.at}${s.detail === null ? '' : ` — ${oneLine(s.detail)}`}`,
    ),
    '',
  ];
}

function declineSection(declines: WakeMessageInput['declines']): string[] {
  if (declines === undefined || declines.declines.length === 0) return [];
  return [
    `## Declines to label (${declines.declines.length})`,
    '',
    'The operator turned down a plan on your goal. Say what they knew that the plan missed with label_gap, ' +
      `one call each: a gap label from ${declines.labels}, with one line; \`nothing-missing\` when it was a ` +
      'judgement call rather than missing knowledge.',
    '',
    ...declines.declines.map(
      (d) => `- \`${d.subject}\`: ${d.what} declined at ${d.at}${d.note === null ? '' : ` — ${oneLine(d.note)}`}`,
    ),
    '',
  ];
}

const RENEWED = [
  '## You are resuming from notes',
  '',
  'This is a fresh session for a goal you have supervised before. Your earlier conversation is not loaded: ' +
    'your notes below are what you kept of it. Call goal_read before you choose, and rewrite your notes ' +
    'before you end this turn if anything in them is out of date.',
  '',
];

const CLOSING =
  'This message is current. Call goal_read only for what it does not say — the whole ticket, CI checks, ' +
  'review threads, the detail of a reading. Then choose: menu_pick with a key exactly as listed, a move of ' +
  'your own, a card, or hold when the right thing is to wait. Give each a one-line reason for the operator, ' +
  'and end your turn.';

function signoffLines(signoff: NonNullable<WakeMessageInput['signoff']> | null): string[] {
  if (signoff === null) return [];
  return [
    '## Your plan, waiting on your sign-off',
    '',
    `- The plan is already on the operator's card (${signoff.proposal}), marked as one you have not signed off. ` +
      'They may decide without you. Call plan_signoff: endorse, or concerns with what they should weigh.',
    `- ${CARD_CHECK}`,
    '',
    ...signoff.plan,
    '',
  ];
}

/** One agent's question or block, for whichever supervisor it was put to. */
export function agentQuestionLine(q: FeatureQuestion): string {
  const what =
    q.worker?.kind === 'block'
      ? `an agent concluded #${q.goal} blocked, and nothing more starts on it until you answer`
      : `an agent working on #${q.goal} asks, and is stopped until you answer`;
  const options = q.options === null ? '' : ` Options: ${q.options.join(' | ')}.`;
  const situation = q.situation === null ? '' : ` The issue: ${oneLine(q.situation)}`;
  return `- Question ${q.id}: ${what}: ${oneLine(q.prompt)}${options}${situation}`;
}

function agentQuestionSection(questions: readonly FeatureQuestion[]): string[] {
  if (questions.length === 0) return [];
  return [
    '## Questions from your agents',
    '',
    ...questions.map(agentQuestionLine),
    '',
    'Answer each with answer_question where the ticket, the plan, the repository or your notes settle it, quoting ' +
      'what it rests on; pass on the rest with forward_question. One left open at the end of this turn goes to the ' +
      'operator.',
    '',
  ];
}

export function renderWakeMessage(input: WakeMessageInput): string {
  const resumed = input.resumed === true && !input.renewed;
  return [
    `# Wake: #${input.goal}`,
    '',
    ...(input.renewed ? RENEWED : []),
    '## The goal',
    '',
    ...briefLines(input.goal, input.brief),
    '',
    `## What happened (${input.events.length})`,
    '',
    ...eventLines(input.events),
    '',
    ...keepToldLines(input.events, 'goal'),
    '## Moves on offer (menu_pick takes the key in backticks)',
    '',
    ...menuLines(input.menu),
    '',
    ...agentQuestionSection(input.agentQuestions ?? []),
    '## Already chosen and waiting',
    '',
    ...pickLines(input.picks, input.cards, input.questions ?? [], input.passedUp ?? [], input.refusedAsks ?? []),
    '',
    ...signoffLines(input.signoff ?? null),
    ...slotSection(input.slots ?? null, input.menu.length > 0 || input.picks.length > 0),
    '## Your timers',
    '',
    ...timerLines(input.timers),
    '',
    ...featureSection(input.feature ?? null, resumed && !input.events.some((e) => e.kind === 'feature_note')),
    ...sendBackSection(input.unlabelled),
    ...declineSection(input.declines),
    ...(input.stepIns ?? []),
    '## Your notes',
    '',
    resumed
      ? 'As you last wrote them in this session; goal_read has them.'
      : input.notes.trim() === ''
        ? '(none yet)'
        : input.notes.trim(),
    '',
    CLOSING,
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
