import { oneLine } from '../../asks/lines.js';
import { writeGoalInstruction } from '../../goalInstructions.js';
import { issueOriginRef } from '../../issueOrigins.js';
import type { Basis, Guidance, GuidanceKind } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import { isModuleKey } from '../module/moduleKey.js';
import { recordStepIn } from '../stepIns/record.js';
import { moduleFor } from '../module/modules.js';

// → docs/spec/guidance.md

export function whoSays(deps: Pick<SupervisorDeps, 'store'>, key: number): string {
  if (isModuleKey(key)) return `the supervisor of module ${moduleFor(deps, key)?.name ?? String(-key)}`;
  return deps.store.features.isFeature(key) ? `the supervisor of feature #${key}` : `the supervisor of #${key}`;
}

/** Keeps what a supervisor told the work under it, for the operator to read and put right. */
export function recordGuidance(
  deps: Pick<SupervisorDeps, 'store'>,
  said: {
    by: number;
    goal: number;
    kind: GuidanceKind;
    asked?: string | null;
    said: string;
    basis: Basis[];
    agentId?: string | null;
  },
): Guidance {
  return deps.store.guidance.record({
    ...said,
    byName: whoSays(deps, said.by),
    asked: said.asked ?? null,
    agentId: said.agentId ?? null,
  });
}

/** Leaves the correction for later agents; a delivered goal stays delivered, since this asks for no new work. */
function instruct(store: SupervisorDeps['store'], originRef: string, text: string): void {
  if (store.verdicts.getDelivery(originRef) === null) writeGoalInstruction(store, originRef, text);
  else store.instructions.addIssueInstruction({ originRef, text });
}

/**
 * The operator puts right something a supervisor said: the goal's agents are told, and the supervisor is woken to
 * mend the record it came from. → docs/spec/guidance.md#putting-it-right
 */
export function correctGuidance(
  deps: Pick<SupervisorDeps, 'store' | 'events' | 'feed' | 'agents'>,
  id: number,
  correction: string,
): Guidance | null {
  const held = deps.store.guidance.get(id);
  if (held === null) return null;
  const about = held.asked === null ? '' : `, asked "${oneLine(held.asked)}"`;
  const said = `"${oneLine(held.said)}"`;
  const text = `${held.byName}${about}, said: ${said}\n\nThat was wrong. ${correction}`;
  const corrected = deps.store.guidance.correct(id, correction);
  recordStepIn(deps.store, {
    owner: held.by,
    goal: held.goal,
    kind: 'corrected',
    subject: `guidance:${id}:${corrected?.correctedAt ?? ''}`,
    asked: held.said,
    said: correction,
  });
  instruct(deps.store, issueOriginRef('root', held.goal), text);
  if (held.agentId !== null) deps.agents.tell(held.agentId, `From the operator: ${text}`);
  const rests = held.basis.map((b) => `${b.where === null ? b.from : `${b.from} ${b.where}`} ("${oneLine(b.quote)}")`);
  deps.events.enqueue({
    goal: held.by,
    kind: 'operator_answered',
    summary:
      `the operator corrected what you told #${held.goal}. You said: ${said}, resting on ${rests.join('; ')}. ` +
      `They say: ${oneLine(correction)}. Its agents are told. Now put right what you worked from, so nothing says it ` +
      'again: suggest a change to the ticket or the document, or change your notes where neither holds it',
    payload: { kind: 'correction' },
    dedupeKey: `guidance:${id}:${corrected?.correctedAt ?? ''}`,
  });
  deps.feed.append({
    goal: held.goal,
    wakeId: null,
    kind: 'decided',
    text: `the operator corrected ${held.byName}: ${oneLine(correction)}`,
  });
  return corrected;
}
