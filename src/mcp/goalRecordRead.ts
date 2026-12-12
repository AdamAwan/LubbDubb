import { allGoalReach } from '../environments/reach.js';
import type { EnvironmentConfig } from '../environments/policy.js';
import { issueOrigin } from '../plans/planning.js';
import { retroDossier } from '../retro/dossier.js';
import { goalRecord } from '../retro/record.js';
import type { Store } from '../store/store.js';
import type { EnvironmentDeploy, Issue, IssueAppraisal } from '../types.js';
import { liveChecks } from '../validation/verdict.js';

// → docs/spec/tool-channel.md

const MAX_PAD_ENTRIES = 40;

interface GoalRecordDeps {
  store: Store;
  environments: readonly EnvironmentConfig[];
}

/** A goal as the harness recorded it: read by the desktop `goal_read` and by a supervisor's. */
export function readGoalRecord(
  deps: GoalRecordDeps,
  issueNumber: number,
): { ok: true; view: Record<string, unknown> } | { ok: false; error: string } {
  const originRef = issueOrigin(issueNumber);
  const record = goalRecord(deps.store, originRef);
  const world = deps.store.world.getWorldBaseline();
  const issue = world?.issues.find((i) => i.number === issueNumber) ?? null;
  if (issue === null && record.plan === null && record.decisions.length === 0) {
    return {
      ok: false,
      error:
        `The harness holds nothing about issue #${issueNumber} — no plan, no decisions, and the last world ` +
        `snapshot does not list it. Check the number: this is what an untracked issue looks like, not a ` +
        `goal nothing has happened on.`,
    };
  }

  const checks = liveChecks(deps.store.validation.listValidationChecks(originRef));
  const retro = deps.store.scratch.getRetrospective(originRef);
  const pad = deps.store.scratch.listScratchEntries(originRef);
  const appraisal = deps.store.verdicts.getAppraisal(originRef);
  return {
    ok: true,
    view: {
      issue: describeIssue(issueNumber, originRef, issue, record.issueTitle),
      observedAt: world?.takenAt ?? null,
      appraisal: describeAppraisal(appraisal),
      record: retroDossier(record),
      validation: checks.map((c) => ({
        letter: c.letter,
        id: c.id,
        title: c.title,
        state: c.state,
        resultNote: c.resultNote,
        resultBy: c.resultBy,
        resultAt: c.resultAt,
      })),
      environments: goalEnvironments(deps, originRef),
      retrospective: retro === null ? null : { summary: retro.summary, document: retro.document },
      scratchpad: pad
        .slice(-MAX_PAD_ENTRIES)
        .map((e) => ({ at: e.createdAt, by: e.authorOriginRef, topic: e.topic, note: e.note })),
    },
  };
}

function describeIssue(
  number: number,
  originRef: string,
  issue: Issue | null,
  recordedTitle: string,
): Record<string, unknown> {
  return {
    number,
    ref: originRef,
    title: issue?.title ?? recordedTitle,
    body: issue?.body ?? null,
    state: issue?.state ?? null,
    workItemState: issue?.workItemState ?? null,
    labels: issue?.labels ?? [],
    url: issue?.url ?? null,
  };
}

function describeAppraisal(appraisal: IssueAppraisal | null): Record<string, unknown> | null {
  return appraisal === null
    ? null
    : {
        verdict: appraisal.verdict,
        summary: appraisal.summary,
        missing: appraisal.missing,
        by: appraisal.by,
        decidedAt: appraisal.decidedAt,
      };
}

function goalEnvironments(deps: GoalRecordDeps, originRef: string): Record<string, unknown>[] {
  if (deps.environments.length === 0) return [];
  const merges = deps.store.environments
    .listGoalLandings()
    .filter((l) => l.goalRef === originRef && l.onIntegration !== false)
    .map((l) => l.mergedAt ?? l.recordedAt);
  const lastMerge = merges.length === 0 ? null : merges.reduce((a, b) => (b > a ? b : a));
  const reach = allGoalReach({
    landings: deps.store.environments.listGoalLandings(),
    readings: deps.store.environments.listEnvironmentReach(),
    nodes: deps.store.graph.listWorkNodes(),
    landed: deps.store.environments.landedPrs(),
    plans: deps.store.plans.listPlans(),
    parts: deps.store.plans.listAllPlanParts(),
    environments: [...deps.environments],
  }).find((g) => g.goalRef === originRef);
  return (reach?.environments ?? []).map((e) => ({
    environment: e.environment,
    status: e.status,
    landed: e.landed,
    total: e.total,
    at: e.at,
    ...onNow(deps, e.environment, lastMerge),
  }));
}

function onNow(deps: GoalRecordDeps, environment: string, lastMerge: string | null): Record<string, unknown> {
  const deploy = deps.store.environments.latestDeploy(environment);
  const deployedAt = deploy?.deployedAt ?? null;
  return {
    release: deploy?.release ?? null,
    deployedAt,
    deployedSinceMerge: sinceMerge(deploy, lastMerge),
  };
}

function sinceMerge(deploy: EnvironmentDeploy | null, lastMerge: string | null): boolean | null {
  if (deploy === null || lastMerge === null) return null;
  if (deploy.deployedAt !== null) return deploy.deployedAt > lastMerge;
  return deploy.observedAt <= lastMerge ? false : null;
}
