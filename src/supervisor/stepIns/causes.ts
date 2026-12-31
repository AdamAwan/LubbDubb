import { oneLine } from '../../asks/lines.js';
import { gapLabelsText, HARNESS_FAULT, labelsText, NOTHING_MISSING } from '../../insights/labels.js';
import type { Store } from '../../store/store.js';
import type { StepIn } from '../../types.js';
import type { StepInCause, StepInsPayload, StepInView } from '../../wire.js';
import { declinesSince } from '../declines.js';
import type { SupervisorDeps } from '../deps.js';
import { whoSays } from '../guidance/guidance.js';
import { labelDepsOf } from '../labelling.js';

// → docs/spec/step-ins.md

const DAY_MS = 24 * 3_600_000;
const TO_EXPLAIN_DAYS = 14;
const SHOWN_DAYS = 28;
const TO_EXPLAIN_SHOWN = 10;
const SAID_MAX = 300;

/** Why the operator had to, as a supervisor judged it; what the harness filled in for want of one is not a cause. */
function causeOf(store: Pick<Store, 'labels'>, subject: string): StepInCause | null {
  const gap = store.labels.useOf('gap', subject);
  if (gap === null || gap.by === 'lubbdubb') return null;
  return { label: gap.label, line: gap.line, by: gap.by, source: store.labels.useOf('source', subject)?.label ?? null };
}

function toExplain(deps: Pick<SupervisorDeps, 'store' | 'now'>, owner: number): StepIn[] {
  const since = new Date(deps.now().getTime() - TO_EXPLAIN_DAYS * DAY_MS).toISOString();
  return deps.store.stepIns
    .ofOwner(owner, since)
    .filter((s) => s.fix === null && causeOf(deps.store, s.subject)?.label !== NOTHING_MISSING)
    .slice(0, TO_EXPLAIN_SHOWN);
}

const DID: Record<StepIn['kind'], string> = {
  corrected: 'corrected what you said',
  answered: 'answered a question that got past you',
  answered_first: 'answered a question before you did',
  note: 'left a note on the goal',
  typed: 'typed to an agent',
  declined: 'turned down a plan',
};

function cut(text: string): string {
  const line = oneLine(text);
  return line.length > SAID_MAX ? `${line.slice(0, SAID_MAX)}…` : line;
}

function stepInLine(store: Pick<Store, 'labels'>, s: StepIn): string {
  const goal = s.goal === null ? '' : ` #${s.goal}:`;
  const asked = s.asked === null ? '' : ` — "${cut(s.asked)}"`;
  const cause = causeOf(store, s.subject);
  const given =
    cause === null ? '' : ` Cause given: ${cause.label}, ${oneLine(cause.line)}. Say what was done about it.`;
  return `- Step-in ${s.id},${goal} the operator ${DID[s.kind]}${asked}. They said: "${cut(s.said)}".${given}`;
}

/** What a supervisor has still to explain, as its wake message lists it; nothing where there is nothing. */
export function stepInSection(deps: Pick<SupervisorDeps, 'store' | 'config' | 'now'>, owner: number): string[] {
  const waiting = toExplain(deps, owner);
  if (waiting.length === 0) return [];
  const labels = labelDepsOf(deps);
  return [
    `## The operator had to step in (${waiting.length})`,
    '',
    'You stand where a senior, a lead or a product owner would, so a person having to step in means something was ' +
      'missing or went wrong. For each one below, first fix the cause where it belongs: suggest the change to the ' +
      'ticket or the document that should have said it, or put it in your notes where neither holds it. Then call ' +
      `explain_step_in once: what was missing, from ${gapLabelsText(labels, true)}; where it should have been ` +
      `written, from ${labelsText(labels, 'source')}; and what you did so it is not needed again. ` +
      `\`${HARNESS_FAULT}\` is for something that was written down and still went wrong; \`${NOTHING_MISSING}\` only ` +
      'where a person was always going to be needed, such as a new wish.',
    '',
    ...waiting.map((s) => stepInLine(deps.store, s)),
    '',
  ];
}

/** When this cause was last said to be fixed before it happened again, for the same supervisor or goal. */
export function cameBackAfter(
  store: Pick<Store, 'labels'>,
  all: readonly Omit<StepIn, 'id'>[],
  stepIn: Omit<StepIn, 'id'>,
): string | null {
  const cause = causeOf(store, stepIn.subject);
  if (cause === null || cause.label === NOTHING_MISSING || cause.label === 'other') return null;
  const fixes = all.flatMap((s) => {
    if (s.subject === stepIn.subject || s.fix === null || s.fix.at >= stepIn.at) return [];
    if (s.owner !== stepIn.owner && (s.goal === null || s.goal !== stepIn.goal)) return [];
    const earlier = causeOf(store, s.subject);
    return earlier?.label === cause.label && earlier.source === cause.source ? [s.fix.at] : [];
  });
  return fixes.sort().at(-1) ?? null;
}

/** Every step-in of the last four weeks, a plan turned down among them, each with its cause and what was done. */
export function readStepIns(deps: Pick<SupervisorDeps, 'store' | 'now'>): StepInsPayload {
  const { store } = deps;
  const since = new Date(deps.now().getTime() - SHOWN_DAYS * DAY_MS).toISOString();
  const declined = declinesSince(store, since).map((d) => ({
    owner: d.goal,
    goal: d.goal,
    kind: 'declined' as const,
    subject: d.subject,
    asked: `The ${d.what} for #${d.goal}`,
    said: d.note ?? '',
    at: d.at,
    fix: null,
  }));
  const all: Omit<StepIn, 'id'>[] = [...store.stepIns.since(since).map(({ id: _id, ...s }) => s), ...declined];
  const view = (s: Omit<StepIn, 'id'>): StepInView => ({
    ...s,
    key: s.subject,
    ownerName: whoSays(deps, s.owner),
    cause: causeOf(store, s.subject),
    cameBackAfter: cameBackAfter(store, all, s),
  });
  return { days: SHOWN_DAYS, stepIns: all.sort((a, b) => b.at.localeCompare(a.at)).map(view) };
}
