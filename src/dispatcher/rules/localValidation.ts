import { issueOriginNumber } from '../../issueOrigins.js';
import { localValidationBriefing } from '../../validation/local/briefing.js';
import {
  localValidationKey,
  localValidationOrigin,
  localValidationOutputDir,
  localValidationProfileDir,
} from '../../validation/local/origin.js';
import { substituteBrowserArgs } from '../../validation/local/policy.js';
import { validationRunStale } from '../../validation/local/stale.js';
import { issueWatchGateReason } from '../issuePickup.js';
import { liveChecks } from '../../validation/verdict.js';
import { readOnlyDispatch } from './readOnlyDispatch.js';
import { partBase } from '../../plans/parts.js';
import type { ExtraMcpServer, Issue, LocalRun, LocalValidation, Plan, PlanPart } from '../../types.js';
import type { RawAction, StageContext } from './context.js';

// → docs/spec/dispatch.md (rule `local-validation`)

export function localValidation(s: StageContext): void {
  for (const row of s.localValidations) {
    if (row.status !== 'pending') continue;

    const run = runToValidate(s, row);
    if (run === null) continue;

    const issueNumber = issueOriginNumber('root', row.originRef);
    if (issueNumber === null) continue;
    const issue = issueToValidate(s, row, issueNumber);
    if (issue === null) continue;

    const origin = localValidationOrigin(issueNumber, row.id);
    if (s.activeOrigins.has(origin)) continue;

    const outputDir = localValidationOutputDir(s.validationRoot, row.originRef, row.id);
    const browser = browserFor(s, outputDir);
    if (browser === null) continue;

    const title = `Validate #${String(issueNumber)} locally`;
    const reason = `${row.requestedBy === 'auto' ? 'The harness asked' : 'The operator asked'} for #${String(issueNumber)} to be validated against the local environment, which is running ${row.ref}.`;
    const plan = s.plansByOrigin.get(row.originRef) ?? null;
    s.candidates.push({
      origin,
      rule: 'local-validation',
      title,
      kind: 'code',
      branch: localValidationKey(issueNumber, row.id),
      reason,
      action: {
        type: 'dispatch_code_agent',
        ...readOnlyDispatch(localValidationKey(issueNumber, row.id), row.commit ?? row.ref),
        title,
        prompt:
          s.templates.render('local-validation', { number: issueNumber, title: issue.title }) +
          localValidationBriefing({
            issue: { number: issueNumber, title: issue.title, body: issue.body },
            plan,
            parts: partsOf(s, plan),
            checks: liveChecks(s.validationChecks.get(row.originRef) ?? []),
            run,
            base: partBaseOf(s, row.ref, issueNumber),
            instruction: s.localValidation.instruction,
            setup: s.localValidation.setup,
            outputDir,
            browserKey: browser[0]?.key ?? null,
            auto: row.requestedBy === 'auto',
            merges: mergesFor(s, row),
          }),
        mcpServers: browser,
        localValidation: { id: row.id, as: 'validation' },
        originRef: origin,
        originTitle: issue.title,
        originSummary: issue.body,
        rule: 'local-validation',
        reason,
      } satisfies RawAction,
    });
  }
}

function mergesFor(s: StageContext, row: LocalValidation): string[] {
  if (row.ref !== s.defaultBranch) return [];
  return (s.ctx.goalLandings ?? [])
    .filter((l) => l.goalRef === row.originRef && l.onIntegration === true)
    .map((l) => l.sha);
}

function issueToValidate(
  s: StageContext,
  row: LocalValidation,
  issueNumber: number,
): Pick<Issue, 'title' | 'body'> | null {
  const live = s.liveIssue(issueNumber);
  if (live !== null) return issueWatchGateReason(live, s.pickup) === null ? live : null;
  if (row.ref !== s.defaultBranch || !s.retained.has(issueNumber)) return null;
  return s.ctx.world.issues.find((issue) => issue.number === issueNumber) ?? null;
}

function runToValidate(s: StageContext, row: LocalValidation): LocalRun | null {
  if (validationRunStale(row, s.liveLocalRun) !== null) return null;
  const run = s.liveLocalRun;
  if (run === null) return null;
  if (run.status !== 'starting' && run.status !== 'running') return null;
  return run;
}

function browserFor(s: StageContext, outputDir: string): ExtraMcpServer[] | null {
  if (s.localValidation.browser === null) return [];
  const launched = substituteBrowserArgs(s.localValidation.browser, {
    outputDir,
    profileDir: localValidationProfileDir(s.validationRoot),
  });
  return 'refused' in launched ? null : [launched];
}

function partsOf(s: StageContext, plan: Plan | null): PlanPart[] {
  if (plan === null) return [];
  return (s.ctx.planParts ?? []).filter((part) => part.planId === plan.id);
}

function partBaseOf(s: StageContext, ref: string, issueNumber: number): string | null {
  const all = s.ctx.planParts ?? [];
  const parts = all.filter((part) => part.branch === ref);
  const part = parts[0];
  if (part === undefined) return null;
  const index = new Map(all.filter((p) => p.planId === part.planId).map((p) => [p.slug, p]));
  const base = partBase(part, index, issueNumber, s.defaultBranch);
  return base === ref ? null : base;
}
