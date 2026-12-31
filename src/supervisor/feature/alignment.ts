import { issueOriginRef } from '../../issueOrigins.js';
import type { SupervisorDeps } from '../deps.js';
import { moduleContextFor } from '../module/modules.js';
import { featureContextFor } from './features.js';

// → docs/spec/feature-supervisor.md#building-to-the-ruling

type Deps = Pick<SupervisorDeps, 'store' | 'config'>;

export type AlignmentAudience = 'plan' | 'build' | 'review';

const NOTES_MAX = 2000;
const TICKET_MAX = 3000;

function cut(text: string, max = NOTES_MAX): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

/**
 * What a planner, a worker building a part, or the fleet reviewer reading its pull request is told the work must
 * line up with: the conflicts the plan declared and its feature supervisor's ruling (not to a planner), the goal's
 * notes, the feature's brief and notes, and the module's conventions. Appended to the prompt, never interpolated; '' where there is nothing to align to.
 */
export function alignmentNoteFor(deps: Deps): (issue: number, audience: AlignmentAudience) => string {
  return (issue, audience) => {
    const lines = [
      ...(audience === 'plan' ? [] : planLines(deps, issue)),
      ...goalLines(deps, issue),
      ...aboveLines(deps, issue, audience),
    ];
    if (lines.length === 0) return '';
    return ['', '', '## What this work must line up with', '', ...lines, CLOSE[audience]].join('\n');
  };
}

const CLOSE: Record<AlignmentAudience, string> = {
  plan:
    'Plan to these: they are where the feature is heading, which the code as it stands does not show. Reusing what is ' +
    'there is the default. Where they say the feature is moving away from how something is done today, do not follow ' +
    'it, however many places do it that way. Where they and the ticket disagree, say so in `conflicts`.',
  build:
    'Build to these, not around them. Where what you find disagrees with the ticket, the plan or these, ' +
    'stop that part and `escalate` it: it reaches the feature’s supervisor before the operator. Do not ' +
    'settle it yourself in either direction.',
  review:
    'Check the diff against these as well as the ticket. Where it departs from the approved plan, the ' +
    'ruling or the module’s conventions without saying why, list each in `departures` on review_report: a ' +
    'departure is a doubt buried after approval, and the feature’s supervisor is told of it.',
};

/** The conflicts the goal's plan declared, and its feature supervisor's ruling on them. */
function planLines(deps: Deps, issue: number): string[] {
  const plan = deps.store.plans.getPlanByOrigin(issueOriginRef('root', issue));
  if (plan === null) return [];
  const lines: string[] = [];
  const conflicts = plan.conflicts?.trim() ?? '';
  if (conflicts !== '') lines.push('**Where the plan found the ticket wrong:**', '', cut(conflicts), '');
  const review = plan.featureReview;
  const ruled = review?.status === 'endorsed' || review?.status === 'concerns';
  const note = review?.note?.trim() ?? '';
  if (ruled && review.feature !== null && note !== '')
    lines.push(`**Feature #${review.feature}’s supervisor ruled on the plan:**`, '', cut(note), '');
  return lines;
}

/** The goal's own supervisor's notes, under a feature or not: how a decision on one part reaches the others. */
function goalLines(deps: Deps, issue: number): string[] {
  const notes = deps.store.supervisor.get(issue)?.notes.trim() ?? '';
  return notes === '' ? [] : [`**Goal #${issue}’s supervisor’s notes:**`, '', cut(notes), ''];
}

/** The goal's feature supervisor's brief and notes and its module's conventions, where each is live; a planner reads the feature's ticket too. */
function aboveLines(deps: Deps, issue: number, audience: AlignmentAudience): string[] {
  const feature = featureContextFor(deps, issue);
  if (feature === null) return [];
  const lines: string[] = [];
  if (audience === 'plan' && feature.ticket !== null)
    lines.push(
      `**Feature #${feature.feature}, “${feature.ticket.title}”, which this goal is part of:**`,
      '',
      cut(feature.ticket.body, TICKET_MAX) || '(no description)',
      '',
    );
  if (feature.brief !== null)
    lines.push(`**Its supervisor’s brief for this goal:**`, '', cut(feature.brief, TICKET_MAX), '');
  if (feature.notes.trim() !== '')
    lines.push(`**Feature #${feature.feature}’s supervisor’s notes:**`, '', cut(feature.notes), '');
  const module = moduleContextFor(deps, feature.feature);
  if (module !== null)
    lines.push(
      `**Module ${module.name}:** its conventions are in \`${module.doc}\`.`,
      ...(module.notes.trim() === '' ? [] : ['', cut(module.notes)]),
      '',
    );
  return lines;
}
