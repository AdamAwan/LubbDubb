import { fleetCanStart } from './steps.js';
import { validationPlanOrigin } from './authoring.js';
import type { ProposedCheck, Proposal, ValidationCheck, ValidationPlanRecord } from '../types.js';

// → docs/spec/20-validation.md#the-check-set-is-proposed-before-it-is-work

/**
 * The proposal's ref is the validation planner's own dispatch origin, minted through the family that
 * declares it: one per goal, already classified. `issue:<n>:plan` is the code plan's and cannot be
 * shared: two proposals on one ref would hold each other.
 */
export function validationPlanProposalRef(issueNumber: number): string {
  return validationPlanOrigin(issueNumber);
}

/** The card a goal's check set is waiting on, if one is pending. */
function pendingValidationPlanProposal(ref: string, proposals: readonly Proposal[]): Proposal | null {
  return proposals.find((p) => p.kind === 'validation_plan' && p.ref === ref && p.status === 'pending') ?? null;
}

export function validationPlanProposalHold(ref: string, proposals: readonly Proposal[]): string | null {
  const standing = pendingValidationPlanProposal(ref, proposals);
  return standing ? `awaiting your accept/reject (${standing.id})` : null;
}

/**
 * A goal whose check set anything may read as work. The stamp is the authority for a set the
 * validation planner authored; the second arm is a set a plan document ingested before authoring
 * moved — one with neither a stamp nor the planner's `note` — which an operator may be halfway
 * through and which no press of theirs ever released. Reading such a set as held would stop a sheet
 * assembling and a dispatch firing on every goal planned before the gate, with nothing red.
 */
export function checkSetReleased(input: {
  record: ValidationPlanRecord | null;
  checks: readonly ValidationCheck[];
}): boolean {
  return checkSetStanding(input.record, () => input.checks).accepted;
}

/**
 * Whether the set is released, and when, where a stamp says so. `acceptedAt` null on a released set is
 * one released before the stamp existed — the ingested set `checkSetReleased`'s second arm reads, where
 * there is neither a stamp nor a `note`.
 */
export interface CheckSetStanding {
  accepted: boolean;
  acceptedAt: string | null;
  /** When the validation planner wrote the set, released or not; null for an ingested set. */
  authoredAt: string | null;
  /**
   * Whether `accepted: false` means a live record — authored, or sent back and carrying the
   * planner's `note` — rather than no check-set record ever existing for this goal. A caller
   * refusing on "not accepted" reads this, not `authoredAt` alone: a reject clears the stamp but
   * the operator still has not accepted the set. → docs/spec/04-post-merge.md#a-sent-back-check-set-is-not-accepted
   */
  awaitingAccept?: boolean;
}

export function checkSetStanding(
  record: ValidationPlanRecord | null,
  checks: () => readonly ValidationCheck[],
): CheckSetStanding {
  const authoredAt = record?.authoredAt ?? null;
  if (record?.releasedAt != null)
    return { accepted: true, acceptedAt: record.releasedAt, authoredAt, awaitingAccept: false };
  // A record carrying the planner's own `note` with no stamp is a set an operator sent back — the same
  // reading `checkSetAuthored` already gives it.
  if (authoredAt !== null || record?.note != null)
    return { accepted: false, acceptedAt: null, authoredAt, awaitingAccept: true };
  return { accepted: checks().length > 0, acceptedAt: null, authoredAt: null, awaitingAccept: false };
}

/**
 * The set as it is put to the operator: one entry per check, carried on the action so the ask draws
 * structure rather than a paragraph. A card that says "three checks" and hands over prose asks for a
 * verdict on a number; a card that draws the journey and who each step falls to asks for one on the
 * set. → docs/spec/20-validation.md#the-check-set-is-proposed-before-it-is-work
 */
export function proposedCheckSet(checks: readonly ValidationCheck[]): ProposedCheck[] {
  return checks.map((check) => ({
    letter: check.letter,
    title: check.title,
    expect: check.expect,
    proof: check.proof ?? '',
    rationale: check.rationale ?? '',
    steps: check.steps.map((step) => ({ kind: step.kind, do: step.do, actor: step.actor, why: step.why })),
    fleetCandidate: check.fleetCandidate,
    candidateWhy: check.candidateWhy,
    fleetBlocked: fleetCanStart(check.steps) === false,
    carriesQuery: check.steps.some((step) => step.kind === 'state'),
  }));
}
