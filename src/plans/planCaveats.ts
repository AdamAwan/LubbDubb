import type { Issue, Plan, PlanCaveat, PlanPart, PullRequest } from '../types.js';
import { unclaimedIssuePrs, wedgeReasons } from './planWedge.js';
import { watchHintDetail } from './watchHint.js';
import { featureReviewCaveat, sentBackCaveat } from './featureReview.js';
import { isNote, isOutstanding, isPick, pickedOption, picksAgainst } from './caveatRules.js';
import { ADD_TO_PLAN, cardCaveats } from './planCard.js';

// → docs/spec/planning.md

export function planCaveats(
  plan: Pick<
    Plan,
    'risks' | 'openQuestions' | 'watchHint' | 'conflicts' | 'featureReview' | 'featureSentBack' | 'card'
  >,
  issue: Issue,
  parts: PlanPart[],
  openPrs: PullRequest[],
): PlanCaveat[] {
  const caveats: PlanCaveat[] = [];
  wedgeReasons(parts).forEach((reason, i) => {
    caveats.push({
      id: `blocked:${i}`,
      label: 'Parts are blocked and cannot be cut',
      detail: reason,
    });
  });
  for (const pr of unclaimedIssuePrs(issue, parts, openPrs)) {
    caveats.push({
      id: `unclaimed-pr:${pr.number}`,
      label: `PR #${pr.number} is open on this issue and unclaimed`,
      detail:
        `“${pr.title}” on ${pr.branch} belongs to no part of this plan. Approving does not close it, hand it to ` +
        `a part, or count it towards the plan.`,
    });
  }
  const conflicts = plan.conflicts?.trim();
  if (conflicts)
    caveats.push({
      id: 'conflicts',
      label: 'Where the ticket disagrees with what the planner found',
      detail: conflicts,
    });
  const review = featureReviewCaveat(plan);
  if (review) caveats.push(review);
  const sentBack = sentBackCaveat(plan);
  if (sentBack) caveats.push(sentBack);
  if (plan.card) caveats.push(...cardCaveats(plan.card));
  // A plan from before cards has nowhere else to put these in front of the operator, so there they hold.
  const kind = plan.card ? { kind: 'note' as const } : {};
  const unsure = plan.openQuestions?.trim();
  if (unsure)
    caveats.push({
      id: 'open-questions',
      label: 'Open questions — approving decides them the planner’s way',
      detail: unsure,
      ...kind,
    });
  const risks = plan.risks?.trim();
  if (risks)
    caveats.push({
      id: 'risks',
      label: 'Risks the planner named',
      detail: risks,
      ...kind,
    });
  if (plan.watchHint)
    caveats.push({
      id: 'watch',
      label: 'How we’ll know it worked',
      detail: watchHintDetail(plan.watchHint),
      ...kind,
    });
  return caveats;
}

export function caveatNotice(caveats: PlanCaveat[]): string {
  const holding = caveats.filter((c) => !isNote(c));
  const notes = caveats.filter(isNote);
  const told = notes.length === 0 ? '' : `\n\nWorth knowing, and holding nothing:\n\n${notes.map(line).join('\n')}`;
  if (holding.length === 0) return told;
  const picks = holding.filter(isPick);
  const howTo = [
    ...(picks.length < holding.length ? [`- Tick each one on the card, or send them with the accept.`] : []),
    ...(picks.length > 0
      ? [
          `- Where one offers options, pick one of them. An answer other than the planner’s, or adding what is ` +
            `missing, sends the plan back to be written that way; the rest release it.`,
        ]
      : [
          `- A tick can carry words — pick between the options one of these offers, or leave the question you still have.`,
        ]),
    `- Words you leave are appended to the plan for whoever works it. They do not send it back for a replan.`,
    `- Rejecting, holding and closing the ticket are not gated: this is about releasing work, not about saying no.`,
  ];
  return (
    `\n\nBefore you decide:\n\n${holding.map(line).join('\n')}\n\n` +
    `Approving is held until each of these is acknowledged:\n\n${howTo.join('\n')}${told}`
  );
}

function line(c: PlanCaveat): string {
  const options = (c.options ?? []).map(
    (o) =>
      `\n  - ${o.label}${c.kind === 'choice' && o.label === c.recommended ? ' (the planner’s choice)' : ''}${o.detail ? `: ${o.detail}` : ''}`,
  );
  const more = options.length === 0 ? '' : `\n${options.join('')}`;
  return `- ${c.label}${c.detail ? `\n\n  ${c.detail.replace(/\n/g, '\n  ')}` : ''}${more}`;
}

export function unacknowledgedCaveats(
  caveats: PlanCaveat[],
  acknowledged: readonly string[],
  answers: readonly CaveatAnswerInput[] = [],
): PlanCaveat[] {
  const ticked = new Set(acknowledged);
  return caveats.filter((c) => isOutstanding(c, ticked.has(c.id), wordsFor(c, answers)));
}

const wordsFor = (caveat: PlanCaveat, answers: readonly CaveatAnswerInput[]): string | undefined =>
  answers.find((a) => a.id === caveat.id)?.answer;

/**
 * The note a plan goes back to its planner with when the operator picked against it, or null where
 * every pick is one the plan is already built on. → docs/spec/planning.md#picking-against-the-planner
 */
export function replanNote(
  caveats: PlanCaveat[],
  answers: readonly CaveatAnswerInput[],
  note: string | undefined,
): string | null {
  if (!caveats.some((c) => picksAgainst(c, wordsFor(c, answers)))) return null;
  const picks = caveats.filter(isPick).flatMap((caveat) => {
    const picked = pickedOption(caveat, wordsFor(caveat, answers));
    return picked === null ? [] : [{ caveat, picked }];
  });
  const lines = picks.map(({ caveat, picked }) => {
    if (caveat.kind === 'gap')
      return picked === ADD_TO_PLAN
        ? `- Cover this, which no part did: "${caveat.label}"`
        : `- Leave this out on purpose, and say so in "outOfScope" rather than as a gap: "${caveat.label}"`;
    return `- ${caveat.label} → ${picked}${picked === caveat.recommended ? '' : ` (the plan had: ${caveat.recommended})`}`;
  });
  const words = note?.trim();
  return [
    'The operator answered the choices, and at least one is not what this plan is built on. Write it again on ' +
      'these answers. They are settled, so do not ask them again:',
    '',
    ...lines,
    ...(words ? ['', words] : []),
  ].join('\n');
}

export interface CaveatAnswerInput {
  id: string;
  answer: string;
}

export function answeredCaveats(
  caveats: PlanCaveat[],
  answers: readonly CaveatAnswerInput[],
): { caveatId: string; label: string; answer: string }[] {
  const raised = new Map(caveats.map((c) => [c.id, c]));
  const kept: { caveatId: string; label: string; answer: string }[] = [];
  for (const { id, answer } of answers) {
    const caveat = raised.get(id);
    const words = answer.trim();
    if (!caveat || words === '') continue;
    kept.push({ caveatId: caveat.id, label: caveat.label, answer: words });
  }
  return kept;
}
