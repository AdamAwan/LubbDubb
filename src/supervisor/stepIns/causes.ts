import { oneLine } from '../../asks/lines.js';
import { gapLabelsText, HARNESS_FAULT, labelsText, NOTHING_MISSING } from '../../insights/labels.js';
import type { Store } from '../../store/store.js';
import type { StepIn } from '../../types.js';
import type { StepInCause, StepInsPayload, StepInView } from '../../wire.js';
import { declinesSince } from '../declines.js';
import type { SupervisorDeps } from '../deps.js';
import { whoSays } from '../guidance/guidance.js';
import { isModuleKey } from '../module/moduleKey.js';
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
  const suggests = isModuleKey(owner) || deps.store.features.isFeature(owner);
  const mend = suggests
    ? 'suggest the change to the ticket or the document that should have said it, or put it in your notes where ' +
      'neither holds it'
    : 'put it in your notes where that is enough for this goal; you cannot change the ticket or a document, so where ' +
      'one of them should have said it, use `operator` and say what it should say';
  return [
    `## The operator had to step in (${waiting.length})`,
    '',
    'You stand where a senior, a lead or a product owner would, so a person having to step in means something was ' +
      'missing or went wrong. For each one below, first fix the cause where it belongs: ' +
      `${mend}. Then call ` +
      `explain_step_in once: what was missing, from ${gapLabelsText(labels, true)}; where it should have been ` +
      `written, from ${labelsText(labels, 'source')}; and what you did so it is not needed again. ` +
      `\`${HARNESS_FAULT}\` is for something that was written down and still went wrong; \`${NOTHING_MISSING}\` only ` +
      'where a person was always going to be needed, such as a new wish.',
    '',
    ...waiting.map((s) => stepInLine(deps.store, s)),
    '',
  ];
}

interface Mended {
  stepIn: StepIn;
  cause: StepInCause;
  at: string;
}

/** Every step-in whose supervisor said it mended the cause; one left to the operator is not mended. */
export function mendedCauses(store: Pick<Store, 'labels' | 'stepIns'>): Mended[] {
  return store.stepIns.since('').flatMap((stepIn) => {
    if (stepIn.fix === null || stepIn.fix.how === 'operator') return [];
    const cause = causeOf(store, stepIn.subject);
    return cause === null ? [] : [{ stepIn, cause, at: stepIn.fix.at }];
  });
}

/** When this cause was last said to be fixed before it happened again, for the same supervisor or goal. */
export function cameBackAfter(
  store: Pick<Store, 'labels'>,
  mended: readonly Mended[],
  stepIn: Omit<StepIn, 'id'>,
): string | null {
  const cause = causeOf(store, stepIn.subject);
  if (cause === null || cause.label === NOTHING_MISSING || cause.label === 'other') return null;
  const same = mended.filter(
    (m) =>
      m.stepIn.subject !== stepIn.subject &&
      m.at < stepIn.at &&
      m.cause.label === cause.label &&
      m.cause.source === cause.source &&
      (m.stepIn.owner === stepIn.owner || (stepIn.goal !== null && m.stepIn.goal === stepIn.goal)),
  );
  return (
    same
      .map((m) => m.at)
      .sort()
      .at(-1) ?? null
  );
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
  const mended = mendedCauses(store);
  const view = (s: Omit<StepIn, 'id'>): StepInView => ({
    ...s,
    key: s.subject,
    ownerName: whoSays(deps, s.owner),
    cause: causeOf(store, s.subject),
    cameBackAfter: cameBackAfter(store, mended, s),
  });
  return { days: SHOWN_DAYS, stepIns: all.sort((a, b) => b.at.localeCompare(a.at)).map(view) };
}
