import { appraisalBranch, appraisalOrigin, hasWorkStarted, isAppraised } from '../../intake/appraisal.js';
import { issueOrigin } from '../../plans/planning.js';
import { relatedWorkNote } from '../../issueRelations.js';
import { predecessorNote } from '../../sequence/dossier.js';
import { readOnlyDispatch } from './readOnlyDispatch.js';
import type { RawAction, StageContext } from './context.js';

// → docs/spec/05-dispatcher.md (rule `issue-appraisal`)

const KIND_NOTE =
  '\n\nOn either verdict, also give appraise_issue the kind of work this ticket asks for — feature, bug or ' +
  'tech_debt — from what the ticket says rather than from its labels. It only tells the operator where the ' +
  "agents' time went.";

export function issueAppraisal(s: StageContext): void {
  const { ctx } = s;
  for (const { issue } of s.eligibleIssues) {
    if (isAppraised(s.appraisals.get(issueOrigin(issue.number)) ?? null, issue)) continue;
    if (hasWorkStarted(issue.number, ctx.tasks)) continue;
    if (s.plansByOrigin.has(issueOrigin(issue.number))) continue;
    const origin = appraisalOrigin(issue.number);
    if (s.activeOrigins.has(origin)) {
      s.appraising.add(issue.number);
      continue;
    }
    const root = issueOrigin(issue.number);
    if ([...s.activeOrigins].some((o) => o === root || o.startsWith(`${root}:`))) continue;

    const branch = appraisalBranch(issue.number);
    const title = `Appraise issue #${issue.number}`;
    const reason = `Nothing has been started for issue #${issue.number}; check the goal can be worked from before dispatching against it.`;
    const candidate = {
      origin,
      rule: 'issue-appraisal' as const,
      title,
      kind: 'code' as const,
      branch,
      reason,
      action: {
        type: 'dispatch_code_agent',
        ...readOnlyDispatch(branch, s.defaultBranch),
        title,
        prompt:
          s.templates.render('issue-appraisal', {
            number: issue.number,
            title: issue.title,
            body: issue.body,
            branch,
          }) +
          KIND_NOTE +
          relatedWorkNote(issue, s.pickup.containerTypes, s.parentCandidates, s.pickup.parentedTypes) +
          predecessorNote(issue, ctx.world.issues, s.sequences),
        originRef: origin,
        originTitle: issue.title,
        originSummary: issue.body,
        rule: 'issue-appraisal',
        reason,
      } satisfies RawAction,
    };

    const hold = s.issueHold(issue.number);
    if (hold) {
      s.candidates.push({ ...candidate, held: hold.held, reason: `${reason} ${hold.reason}` });
      continue;
    }
    if (s.consider(candidate)) s.appraising.add(issue.number);
  }
}
