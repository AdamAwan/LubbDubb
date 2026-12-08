import type { Escalation, HumanTask } from '../../types.js';
import type { AskUrgency } from '../askRow.js';
import type { AskDraft, AskInputs } from '../queue.js';

// → docs/spec/11-needs-you.md#one-card

/** Every kind, by the family Needs you draws it in. Adding a kind here is the whole of declaring it. */
export const FAMILY_KINDS = {
  wrong: ['watch'],
  questions: ['escalation', 'questions', 'permission', 'profile', 'reply'],
  decisions: [
    'plan',
    'order',
    'merge',
    'shortfall',
    'findings',
    'intake',
    'validation_plan',
    'placement',
    'assign',
    'assigned',
    'bot_pr',
  ],
  work: ['bench', 'close_out', 'validate', 'watch_reading', 'unwatched'],
  descriptions: ['describe', 'description_wrong', 'description_note'],
  fleet: [
    'config',
    'config_gap',
    'recovery',
    'dispatch',
    'fleet_stall',
    'burn',
    'limit',
    'supply',
    'upgrade',
    'project_pull',
  ],
} as const;

export type AskFamily = keyof typeof FAMILY_KINDS;

export type AskKind = (typeof FAMILY_KINDS)[AskFamily][number];

type KindTone = 'red' | 'amber' | 'blue' | 'green';

/** The two lines every card carries under its headline, whatever its kind. */
export interface AskFrame {
  /** Why a person, and not the fleet, has to answer this. One line. */
  why: string;
  /** What stands still until it is answered, or null where nothing does. One line. */
  waiting: string | null;
}

/** One kind of card: how it is named and drawn, where it sorts, and how it says why it is yours. */
export interface CardKind {
  /** The word on the tag. */
  label: string;
  /** A text-presentation BMP glyph drawn before the word; never one with an emoji variant. */
  symbol: string;
  /** Red is a fault, amber a gate, blue something to read, green the step after a delivery. */
  tone: KindTone;
  /** What answering it is, as the press says it. */
  verb: string;
  /** Its tier before parts held behind it promote it. */
  urgency: AskUrgency;
  /** How far along the work behind it is, `0` nearest done; breaks Focus mode's ties. */
  stage: number;
  /** The card's frame, read off the row and the snapshot it came from. */
  frame: (row: AskDraft, inputs: AskInputs) => AskFrame;
}

export type FamilyCards<F extends AskFamily> = Record<(typeof FAMILY_KINDS)[F][number], CardKind>;

/** The escalation a row is about, where it is about one. */
export function escalationOf(row: AskDraft, inputs: AskInputs): Escalation | undefined {
  const { subject } = row;
  return subject.type === 'escalation' ? inputs.escalations.find((e) => e.id === subject.escalationId) : undefined;
}

/** The bench task a row is about, where it is about one. */
export function taskOf(row: AskDraft, inputs: AskInputs): HumanTask | undefined {
  const { subject } = row;
  return subject.type === 'human_task' ? (inputs.humanTasks ?? []).find((t) => t.id === subject.taskId) : undefined;
}

/** What the author of an escalation or task said for themselves, where they said it. */
export function authoredFrame(
  source: { whyYou?: string | null; blocking?: string | null } | undefined,
): Partial<AskFrame> {
  const why = source?.whyYou?.trim() ?? '';
  const waiting = source?.blocking?.trim() ?? '';
  return { ...(why === '' ? {} : { why }), ...(waiting === '' ? {} : { waiting }) };
}

/** "The agent on “…” is parked until you answer", or the bare form where the agent has no task title. */
export function agentParked(row: Pick<AskDraft, 'agentLabel' | 'agentId'>): string | null {
  if (row.agentId === null) return null;
  return row.agentLabel === null
    ? 'An agent is parked until you answer'
    : `The agent on “${row.agentLabel}” is parked until you answer`;
}

/** The goal a row is on, as `#n`, or null. */
export function goalTag(row: Pick<AskDraft, 'goalRef'>): string | null {
  const m = /^issue:(\d+)/.exec(row.goalRef ?? '');
  return m?.[1] === undefined ? null : `#${m[1]}`;
}
