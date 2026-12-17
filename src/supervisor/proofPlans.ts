import type { ErrorRecorder } from '../errorLog.js';
import type { EscalationInbox } from '../escalation/escalationInbox.js';
import type { Escalation, ProofItem, ProofLooksFor, ProofPlanStatus } from '../types.js';
import type { SupervisorDeps } from './deps.js';

// → docs/spec/post-merge.md#the-proof-plan

export function looksFor(item: Pick<ProofItem, 'looksFor'>): ProofLooksFor {
  return item.looksFor ?? 'harm';
}

function placeProblems(item: ProofItem): string[] {
  if (item.kind === 'local' && item.environment !== undefined)
    return [`${item.id}: a local item runs on the goal's branch, not in an environment`];
  if (item.kind !== 'local' && item.branch !== undefined)
    return [`${item.id}: only a local item names a branch; the others run once the work is released`];
  return [];
}

export function proofPlanProblems(items: readonly ProofItem[]): string[] {
  const out: string[] = [];
  if (items.length === 0) out.push('a proof plan has at least one item');
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) out.push(`item id "${item.id}" is used twice`);
    seen.add(item.id);
    for (const field of ['what', 'how', 'passWhen'] as const)
      if (item[field].trim() === '') out.push(`${item.id}: ${field} is empty`);
    if (item.kind === 'watch' && (item.seenWhen ?? '').trim() === '')
      out.push(`${item.id}: a watch item needs seenWhen, what counts as the changed path having run`);
    out.push(...placeProblems(item));
    if (looksFor(item) === 'usage' && item.kind !== 'watch')
      out.push(`${item.id}: a usage item is a watch, because use is read over time`);
  }
  if (items.length > 0 && items.every((item) => looksFor(item) === 'harm'))
    out.push(
      'every item looks for harm: add at least one that looks for the good the change should do (effect) or how much it is used (usage)',
    );
  return out;
}

export function proofPlanPrompt(input: {
  goal: number;
  version: number;
  items: readonly ProofItem[];
  doneWhen: string;
  cannotCheck: string | null;
}): string {
  const lines = input.items.map((item) => {
    const where = item.environment === undefined ? '' : ` (${item.environment})`;
    const seen = item.seenWhen === undefined ? '' : `; seen when ${item.seenWhen}`;
    return `- ${item.kind} ${item.id}${where}, for ${looksFor(item)}: ${item.what} — by ${item.how}; passes when ${item.passWhen}${seen}`;
  });
  return [
    `Accept the proof plan for #${input.goal} (version ${input.version})?`,
    '',
    ...lines,
    '',
    `Done when: ${input.doneWhen}`,
    ...(input.cannotCheck === null ? [] : [`Cannot check: ${input.cannotCheck}`]),
  ].join('\n');
}

const ACCEPT = /^\s*(accept(ed)?|approved?|yes|ok(ay)?|lgtm)\b[\s.,:;!—-]*/i;

export function proofPlanAnswer(response: string): {
  status: Exclude<ProofPlanStatus, 'proposed'>;
  note: string | null;
} {
  const accepted = ACCEPT.exec(response);
  if (accepted !== null) {
    const rest = response.slice(accepted[0].length).trim();
    return { status: 'accepted', note: rest === '' ? null : rest };
  }
  const note = response.trim();
  return { status: 'sent_back', note: note === '' ? null : note };
}

interface ProofPlanCard {
  goal: number;
  version: number;
}

function proofPlanCardOf(escalation: Pick<Escalation, 'context'>): ProofPlanCard | null {
  const raw = escalation.context['supervisor'];
  if (typeof raw !== 'object' || raw === null) return null;
  const marker = raw as Record<string, unknown>;
  if (marker['kind'] !== 'proof_plan') return null;
  const { goal, version } = marker;
  return typeof goal === 'number' && typeof version === 'number' ? { goal, version } : null;
}

function settleProofPlan(
  store: SupervisorDeps['store'],
  escalation: Escalation,
  answer: { status: Exclude<ProofPlanStatus, 'proposed'>; note: string | null },
): void {
  const card = proofPlanCardOf(escalation);
  if (card === null) return;
  const newest = store.supervisor.newestProofPlan(card.goal);
  if (newest === null || newest.version !== card.version || newest.status !== 'proposed') return;
  if (answer.status === 'sent_back') sendBackProofPlan(store, card.goal, card.version, answer.note);
  else store.supervisor.setProofPlanStatus(card.goal, card.version, answer.status, answer.note);
}

/** A proof plan sent back, from its card or from the spot-check. → docs/spec/autonomy.md#sending-a-pass-back */
export function sendBackProofPlan(
  store: SupervisorDeps['store'],
  goal: number,
  version: number,
  note: string | null,
): void {
  store.supervisor.setProofPlanStatus(goal, version, 'sent_back', note);
  store.sendBacks.record({ goal, kind: 'proof_plan', ref: `proof_plan:${goal}:${version}`, detail: note });
}

export function listenForProofPlanAnswers(
  deps: Pick<SupervisorDeps, 'store'>,
  escalations: EscalationInbox,
  errors: ErrorRecorder,
): void {
  const guarded = (escalation: Escalation, answer: () => ReturnType<typeof proofPlanAnswer>): void => {
    try {
      settleProofPlan(deps.store, escalation, answer());
    } catch (err) {
      errors.record({
        source: 'runtime',
        message: `The answer to proof-plan card ${escalation.id} could not be recorded: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
    }
  };
  escalations.on('answered', ({ escalation }: { escalation: Escalation }) =>
    guarded(escalation, () => proofPlanAnswer(escalation.response ?? '')),
  );
  escalations.on('dismissed', (escalation: Escalation) =>
    guarded(escalation, () => ({ status: 'sent_back', note: dismissalReason(escalation) })),
  );
}

function dismissalReason(escalation: Escalation): string {
  const dismissal = escalation.context['dismissal'];
  const reason =
    typeof dismissal === 'object' && dismissal !== null ? (dismissal as Record<string, unknown>)['reason'] : null;
  return typeof reason === 'string' && reason.trim() !== '' ? reason : 'Dismissed without an answer.';
}

export function openProofPlanCards(escalations: readonly Escalation[], goal: number): Escalation[] {
  return escalations.filter((e) => e.status === 'open' && proofPlanCardOf(e)?.goal === goal);
}
