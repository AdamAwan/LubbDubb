import { supersededReason } from '../admission.js';
import { planCardNote } from '../../plans/planCard.js';
import { conflictsNote, sentBackNote } from '../../plans/featureReview.js';
import { budgetNote } from '../../pr/prSplit.js';
import { atomNote } from '../../plans/atoms.js';
import { prototypeNote } from '../../plans/interfaces.js';
import { PLAN_FILE } from '../../plans/planDocument.js';
import { issueOrigin, planBranch, planOrigin } from '../../plans/planning.js';
import { currentPlanSummary } from '../../plans/parts.js';
import { freshReplanNote } from '../../plans/freshReplan.js';
import { relatedWorkNote } from '../../issueRelations.js';
import { readOnlyDispatch, readOnlyNote } from './readOnlyDispatch.js';
import { investigationNote, investigationStanding } from '../../intake/investigation.js';
import { investigationSupersedes } from './issueInvestigate.js';
import type { RuleHeld } from '../admission.js';
import type { Issue, Plan } from '../../types.js';
import type { RawAction, StageContext } from './context.js';

// → docs/spec/dispatch.md (rule `issue-plan`)

function planHold(
  s: StageContext,
  issue: Issue,
  reason: string,
  planner: 'dispatch' | 'cooldown',
): { reason: string; held: RuleHeld | undefined } {
  const issueNumber = issue.number;
  if (s.appraising.has(issueNumber)) return { reason: supersededReason('issue-appraisal', reason), held: 'superseded' };
  const investigation = investigationSupersedes(s, issue, reason);
  if (investigation !== null) return { reason: investigation, held: 'superseded' };
  const hold = s.issueHold(issueNumber);
  if (hold) return { reason: `${reason} ${hold.reason}`, held: hold.held };
  const brief = s.briefHold(issueNumber, s.now);
  if (brief !== null) return { reason: `${reason} ${brief}`, held: 'briefing' };
  return { reason, held: planner === 'cooldown' ? 'cooldown' : undefined };
}

function planTemplate(s: StageContext, issue: Issue, branch: string, replanOf: Plan | null): string {
  const vars = { number: issue.number, title: issue.title, body: issue.body, branch, planFile: PLAN_FILE };
  if (!replanOf) return s.templates.render('issue-plan', vars);
  const fresh = replanOf.freshReplan;
  if (fresh?.pending) return s.templates.render('issue-plan', vars) + freshReplanNote(fresh);
  const parts = (s.ctx.planParts ?? []).filter((p) => p.planId === replanOf.id);
  return s.templates.render('issue-replan', { ...vars, current: currentPlanSummary(replanOf, parts, s.prRefStyle) });
}

function escalatePlanner(s: StageContext, issue: Issue, attempts: number): void {
  const origin = planOrigin(issue.number);
  if (planHold(s, issue, '', 'dispatch').held !== undefined) return;
  s.raw.push({
    type: 'escalate_to_human',
    escalationType: 'resolve_ambiguity',
    prompt: s.templates.render('issue-plan-escalation', { number: issue.number, title: issue.title, attempts }),
    context: { originRef: origin, taskTitle: `Plan issue #${issue.number}` },
    rule: 'issue-plan',
    admission: 'cooldown-escalate',
    reason: `Origin ${origin} hit the ${s.cooldown.maxAttempts}-attempt cap without producing a plan — escalating, because nothing is implemented without one.`,
  } satisfies RawAction);
}

function planReason(issue: number, replanOf: Plan | null): string {
  if (replanOf === null) return `Open issue #${issue} has no plan yet; plan it before dispatching work.`;
  if (replanOf.freshReplan?.pending)
    return `Issue #${issue} was sent back to be planned again from scratch: ${replanOf.freshReplan.why}`;
  if (replanOf.featureSentBack?.length)
    return `The supervisor of issue #${issue}'s feature sent its plan back; plan it again in the direction it gave.`;
  return `Issue #${issue} was sent back for replanning; plan it again from its current state.`;
}

export function issuePlan(s: StageContext): void {
  for (const { issue } of s.eligibleIssues) {
    const route = s.routes.get(issue.number);
    if (route?.route === 'escalated') {
      if (route.raise !== null) escalatePlanner(s, issue, route.raise.attempts);
      continue;
    }
    if (route?.route !== 'planning') continue;
    const origin = planOrigin(issue.number);
    if (s.activeOrigins.has(origin)) continue;
    const branch = planBranch(issue.number);
    const existing = s.plansByOrigin.get(issueOrigin(issue.number)) ?? null;
    const replan = existing !== null && existing.status === 'planning';
    const title = replan ? `Replan issue #${issue.number}` : `Plan issue #${issue.number}`;
    const reason = planReason(issue.number, replan ? existing : null);
    const hold = planHold(s, issue, reason, route.planner);
    s.candidates.push({
      origin,
      rule: 'issue-plan',
      title,
      kind: 'code',
      branch,
      reason: hold.reason,
      held: hold.held,
      action: {
        type: 'dispatch_code_agent',
        ...readOnlyDispatch(branch, s.defaultBranch),
        title,
        prompt:
          planTemplate(s, issue, branch, replan ? existing : null) +
          readOnlyNote(
            `Your plan needs neither: plan_submit records it directly, and ${PLAN_FILE} is read off disk where ` +
              'you write it.',
          ) +
          s.discussionNote(issue.number) +
          budgetNote(s.planning.fileBudget) +
          atomNote() +
          prototypeNote() +
          relatedWorkNote(issue, s.pickup.containerTypes, s.parentCandidates, s.pickup.parentedTypes) +
          investigationNote(investigationStanding(s.investigations, issue.number)) +
          conflictsNote() +
          planCardNote() +
          s.alignmentNote(issue.number, 'plan') +
          sentBackNote(replan ? existing : null) +
          s.watchNote +
          s.testPartNote +
          s.screenCheckNote,
        originRef: origin,
        originTitle: issue.title,
        originSummary: issue.body,
        rule: 'issue-plan',
        reason,
      } satisfies RawAction,
    });
  }
}
