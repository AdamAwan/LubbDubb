import { goalOf, planOrigins, prGoalsFromAll } from '../graph/prGoals.js';
import { issueOriginRef, issueSubtreeNumber } from '../issueOrigins.js';
import { prOriginNumber, standsFor } from '../primitives.js';
import type { MirroredTicket } from '../store/tickets.js';
import type { Store } from '../store/store.js';
import type {
  Escalation,
  FeatureQuestion,
  GoalEvidence,
  HumanTask,
  Issue,
  IssueAppraisal,
  IssueConclusion,
  IssueDelivery,
  IssueInvestigation,
  IssueRun,
  IssueShortfall,
  Job,
  LocalValidation,
  ModuleQuestion,
  Plan,
  PlanPart,
  PrReview,
  PullRequest,
  Retrospective,
  ReviewDecision,
  ScratchEntry,
  SupervisorPick,
  TaskSummary,
  ValidationCheck,
  WorkNode,
} from '../types.js';
import type { SearchHit } from '../wire.js';

// → docs/spec/search.md#what-is-searched

export interface SearchRecord extends Omit<SearchHit, 'snippet'> {
  /** The goal the record belongs to, or its pull request where no goal owns that. */
  group: string | null;
  text: string[];
}

export interface SearchInputs {
  tickets: readonly Pick<
    MirroredTicket,
    'number' | 'title' | 'labels' | 'state' | 'workItemState' | 'changedAt' | 'parent'
  >[];
  issues: readonly Pick<Issue, 'number' | 'title' | 'body' | 'labels' | 'state' | 'workItemState' | 'linkedPrNumber'>[];
  issueRuns: readonly IssueRun[];
  /** Later rows win where a number appears twice. */
  pullRequests: readonly PullRequest[];
  nodes: readonly WorkNode[];
  plans: readonly Plan[];
  planParts: readonly PlanPart[];
  escalations: readonly Escalation[];
  featureQuestions: readonly FeatureQuestion[];
  moduleQuestions: readonly ModuleQuestion[];
  humanTasks: readonly HumanTask[];
  picks: readonly SupervisorPick[];
  reviewDecisions: readonly ReviewDecision[];
  investigations: readonly IssueInvestigation[];
  conclusions: readonly IssueConclusion[];
  deliveries: readonly IssueDelivery[];
  shortfalls: readonly IssueShortfall[];
  appraisals: readonly IssueAppraisal[];
  prReviews: readonly PrReview[];
  evidence: readonly GoalEvidence[];
  checks: readonly ValidationCheck[];
  localValidations: readonly LocalValidation[];
  retrospectives: readonly Retrospective[];
  notes: readonly ScratchEntry[];
  jobs: readonly Job[];
  tasks: readonly TaskSummary[];
}

const EVERY = -1;

export function readSearchInputs(store: Store): SearchInputs {
  const world = store.world.getWorldBaseline();
  return {
    tickets: store.tickets.listTrackerItems(),
    issues: world?.issues ?? [],
    issueRuns: store.runs.listIssueRuns(),
    pullRequests: [
      ...store.prArchive.listArchivedPrs(),
      ...(world?.closedPullRequests ?? []),
      ...(world?.pullRequests ?? []),
    ],
    nodes: store.graph.listWorkNodes(),
    plans: store.plans.listPlans(),
    planParts: store.plans.listAllPlanParts(),
    escalations: store.escalations.listEscalations(),
    featureQuestions: store.features.recentQuestions(EVERY),
    moduleQuestions: store.modules.recentQuestions(EVERY),
    humanTasks: store.humanTasks.listAllHumanTasks(),
    picks: store.supervisor.listPicks(),
    reviewDecisions: store.supervisor.reviewDecisions.list(),
    investigations: store.investigations.list(),
    conclusions: store.verdicts.listIssueConclusions(),
    deliveries: store.verdicts.listDeliveries(),
    shortfalls: store.verdicts.listShortfalls(),
    appraisals: store.verdicts.listAppraisals(),
    prReviews: store.prReviews.listPrReviews(),
    evidence: store.supervisor.listAllEvidence(),
    checks: store.validation.listAllValidationChecks(),
    localValidations: store.localValidations.listLatestLocalValidations(),
    retrospectives: store.scratch.listRetrospectives(),
    notes: store.scratch.listAllScratchEntries(),
    jobs: store.jobs.listJobs(EVERY),
    tasks: store.tasks.listTasks(),
  };
}

type Placed = Pick<SearchRecord, 'ref' | 'group'>;
type Place = (originRef: string | null) => Placed;
type Text = string | null | undefined;

/** A record before it is placed, naming only the origin it was recorded against. */
type Draft = Omit<SearchRecord, 'ref' | 'group' | 'agentId'> & { originRef: string | null; agentId?: string | null };

const NOWHERE: Placed = { ref: null, group: null };

function texts(...parts: (Text | readonly string[])[]): string[] {
  return parts.flat().filter((part): part is string => typeof part === 'string' && part.trim() !== '');
}

function firstLine(text: string): string {
  return text.trim().split('\n')[0]!.trim();
}

/** A supervisor's key: a goal or Feature above zero, a module below it. */
function keyRef(key: number | null): string | null {
  return key !== null && key > 0 ? issueOriginRef('root', key) : null;
}

function placer(inputs: SearchInputs): Place {
  const goals = prGoalsFromAll(inputs);
  const jobs = new Map(inputs.jobs.map((job) => [job.id, job]));
  return (originRef) => {
    const origin = standsFor(originRef, (id) => jobs.get(id));
    const issue = issueSubtreeNumber(origin);
    if (issue !== null) {
      const ref = issueOriginRef('root', issue);
      return { ref, group: ref };
    }
    const pr = prOriginNumber(origin);
    if (pr === null) return NOWHERE;
    return { ref: `pr:${pr}`, group: goalOf(goals, pr) };
  };
}

interface TicketSources {
  issue: SearchInputs['issues'][number] | undefined;
  ticket: SearchInputs['tickets'][number] | undefined;
  run: IssueRun | undefined;
}

function ticketText({ issue, ticket, run }: TicketSources): string[] {
  const parent = ticket?.parent ?? null;
  const labels = (issue ?? ticket ?? run)?.labels ?? [];
  return texts((issue ?? run)?.body, parent === null ? null : `Under #${parent.number} ${parent.title}`, labels);
}

function ticketState({ issue, ticket, run }: TicketSources): string | null {
  return issue?.workItemState ?? ticket?.workItemState ?? run?.workItemState ?? (issue ?? ticket)?.state ?? null;
}

function ticketRecords(inputs: SearchInputs): Draft[] {
  const issues = new Map(inputs.issues.map((issue) => [issue.number, issue]));
  const runs = new Map(inputs.issueRuns.map((run) => [run.issueNumber, run]));
  const tickets = new Map(inputs.tickets.map((ticket) => [ticket.number, ticket]));
  return [...new Set([...tickets.keys(), ...issues.keys(), ...runs.keys()])].map((number) => {
    const from = { issue: issues.get(number), ticket: tickets.get(number), run: runs.get(number) };
    return {
      kind: 'ticket',
      id: String(number),
      originRef: issueOriginRef('root', number),
      title: (from.issue ?? from.ticket ?? from.run)?.title ?? '',
      text: ticketText(from),
      state: ticketState(from),
      at: from.ticket?.changedAt ?? from.run?.updatedAt ?? null,
    };
  });
}

function prRecords(inputs: SearchInputs): Draft[] {
  const byNumber = new Map(inputs.pullRequests.map((pr) => [pr.number, pr]));
  return [...byNumber.values()].map((pr) => ({
    kind: 'pr',
    id: String(pr.number),
    originRef: `pr:${pr.number}`,
    title: pr.title,
    text: texts(
      pr.body,
      pr.branch,
      pr.author,
      pr.labels ?? [],
      (pr.reviewThreads ?? []).flatMap((thread) => [thread.body, ...thread.replies.map((reply) => reply.body)]),
      pr.reviewThreads === undefined ? pr.unresolvedComments.map((comment) => comment.body) : [],
    ),
    state: pr.merged === true ? 'merged' : (pr.state ?? null),
    at: pr.closedAt ?? null,
  }));
}

function planRecords(inputs: SearchInputs): Draft[] {
  const origins = planOrigins(inputs.plans);
  return [
    ...inputs.plans.map((plan): Draft => ({
      kind: 'plan',
      id: plan.id,
      originRef: plan.originRef,
      title: plan.title,
      text: texts(
        plan.diagnosis,
        plan.approach,
        plan.reason,
        plan.risks,
        plan.outOfScope,
        plan.alternatives,
        plan.openQuestions,
        plan.verification,
        plan.conflicts,
        plan.document,
      ),
      state: plan.status,
      at: plan.updatedAt,
    })),
    ...inputs.planParts.map((part): Draft => ({
      kind: 'plan',
      id: part.id,
      originRef: origins.get(part.planId) ?? null,
      title: part.title,
      text: texts(
        part.scope,
        part.rationale,
        part.acceptance,
        part.outcomeSummary,
        part.blockedReason,
        part.touches,
        part.branch,
      ),
      state: part.status,
      at: part.updatedAt,
    })),
  ];
}

function escalationOrigin(
  ask: Escalation,
  plans: ReadonlyMap<string, string>,
  tasks: ReadonlyMap<string, TaskSummary>,
): string | null {
  const { originRef, planId, issueNumber, prNumber } = ask.context;
  const worked = ask.taskId === null ? null : (tasks.get(ask.taskId)?.originRef ?? null);
  if (worked !== null) return worked;
  if (typeof originRef === 'string') return originRef;
  if (typeof prNumber === 'number') return `pr:${prNumber}`;
  if (typeof issueNumber === 'number') return issueOriginRef('root', issueNumber);
  return typeof planId === 'string' ? (plans.get(planId) ?? null) : null;
}

function askRecords(inputs: SearchInputs): Draft[] {
  const tasks = new Map(inputs.tasks.map((task) => [task.id, task]));
  const plans = planOrigins(inputs.plans);
  const question = (asked: FeatureQuestion | ModuleQuestion, id: string): Draft => ({
    kind: 'ask',
    id,
    originRef: keyRef(asked.goal) ?? keyRef(asked.feature),
    title: firstLine(asked.prompt),
    text: texts(asked.answer, asked.prompt, asked.situation, asked.expected, asked.reason, asked.options ?? []),
    state: asked.status,
    at: asked.settledAt ?? asked.createdAt,
  });
  return [
    ...inputs.escalations.map((ask): Draft => ({
      kind: 'ask',
      id: ask.id,
      originRef: escalationOrigin(ask, plans, tasks),
      title: firstLine(ask.prompt),
      text: texts(
        ask.response,
        ask.prompt,
        ask.context.situation,
        ask.context.expected,
        ask.context.whyYou,
        ask.context.draft,
      ),
      state: ask.status,
      at: ask.answeredAt ?? ask.createdAt,
    })),
    ...inputs.featureQuestions
      .filter((q) => q.escalationId === null)
      .map((q) => question(q, `feature-question:${q.id}`)),
    ...inputs.moduleQuestions.filter((q) => q.escalationId === null).map((q) => question(q, `module-question:${q.id}`)),
    ...inputs.humanTasks.map((task): Draft => ({
      kind: 'ask',
      id: task.id,
      originRef: task.originRef,
      title: task.title,
      text: texts(task.resolution, task.detail, task.situation, task.whyYou, task.blocking),
      state: task.status,
      at: task.resolvedAt ?? task.createdAt,
    })),
  ];
}

function decisionRecords(inputs: SearchInputs): Draft[] {
  return [
    ...inputs.picks.map((pick): Draft => ({
      kind: 'decision',
      id: `pick:${pick.id}`,
      originRef: keyRef(pick.goal),
      title: firstLine(pick.reason),
      text: texts(pick.reason, pick.note, pick.detail),
      state: pick.status,
      at: pick.closedAt ?? pick.createdAt,
    })),
    ...inputs.reviewDecisions.map((ruling): Draft => ({
      kind: 'decision',
      id: `review-decision:${ruling.id}`,
      originRef: keyRef(ruling.goal),
      title: firstLine(ruling.decisions),
      text: texts(ruling.decisions, ruling.reason),
      state: null,
      at: ruling.decidedAt,
    })),
  ];
}

function findingRecords(inputs: SearchInputs): Draft[] {
  const verdict = (
    id: string,
    row: { originRef: string; updatedAt: string },
    title: string,
    state: string,
    text: string[],
  ): Draft => ({
    kind: 'verdict',
    id: `${id}:${row.originRef}`,
    originRef: row.originRef,
    title: firstLine(title),
    text,
    state,
    at: row.updatedAt,
  });
  return [
    ...inputs.investigations.map((found): Draft => ({
      kind: 'investigation',
      id: `investigation:${found.originRef}`,
      originRef: found.originRef,
      title: firstLine(found.rootCause),
      text: texts(found.rootCause, found.reproduction, found.locations, found.blastRadius),
      state: found.resolution,
      at: found.resolvedAt ?? found.decidedAt,
    })),
    ...inputs.conclusions.map((row) => verdict('conclusion', row, row.note, row.verdict, texts(row.note))),
    ...inputs.deliveries.map((row) =>
      verdict('delivery', row, row.summary, 'delivered', texts(row.summary, row.detail)),
    ),
    ...inputs.shortfalls.map((row) =>
      verdict('shortfall', row, row.summary, 'fell short', texts(row.summary, row.detail)),
    ),
    ...inputs.appraisals.map((row) =>
      verdict('appraisal', row, row.summary, row.verdict, texts(row.summary, row.missing)),
    ),
    ...inputs.prReviews.map((review): Draft => ({
      kind: 'review',
      id: `review:${review.prNumber}`,
      originRef: `pr:${review.prNumber}`,
      title: firstLine(review.summary),
      text: texts(review.summary, review.findings, review.departures ?? []),
      state: review.verdict,
      at: review.reviewedAt,
    })),
  ];
}

function evidenceRecords(inputs: SearchInputs): Draft[] {
  return [
    ...inputs.evidence.map((row): Draft => ({
      kind: 'evidence',
      id: `evidence:${row.id}`,
      originRef: keyRef(row.goal),
      title: firstLine(row.summary),
      text: texts(row.summary, row.detail, row.environment),
      state: row.verdict,
      at: row.createdAt,
    })),
    ...inputs.checks.map((check): Draft => ({
      kind: 'evidence',
      id: `check:${check.originRef}:${check.id}`,
      originRef: check.originRef,
      title: check.title,
      text: texts(check.resultNote, check.do, check.expect, check.proof, check.rationale),
      state: check.state,
      at: check.resultAt,
    })),
    ...inputs.localValidations.map((run): Draft => ({
      kind: 'evidence',
      id: `local-validation:${run.id}`,
      originRef: run.originRef,
      title: firstLine(run.summary ?? 'Local validation'),
      text: texts(
        run.summary,
        run.findings.flatMap((finding) => [finding.title, finding.detail]),
        run.note,
        run.plan,
      ),
      state: run.status,
      at: run.endedAt ?? run.requestedAt,
    })),
  ];
}

function writtenRecords(inputs: SearchInputs): Draft[] {
  return [
    ...inputs.retrospectives.map((retro): Draft => ({
      kind: 'retro',
      id: `retro:${retro.originRef}`,
      originRef: retro.originRef,
      title: firstLine(retro.summary),
      text: texts(retro.summary, retro.document),
      state: null,
      at: retro.updatedAt,
    })),
    ...inputs.notes.map((note): Draft => ({
      kind: 'note',
      id: note.id,
      originRef: note.padRef,
      title: note.topic ?? firstLine(note.note),
      text: texts(
        note.note,
        note.decision === null
          ? []
          : [
              note.decision.chose,
              note.decision.because,
              ...note.decision.rejected.flatMap((other) => [other.alternative, other.because]),
            ],
      ),
      state: null,
      at: note.createdAt,
    })),
  ];
}

function workRecords(inputs: SearchInputs): Draft[] {
  return [
    ...inputs.jobs.map((job): Draft => ({
      kind: 'job',
      id: job.id,
      originRef: job.originRef,
      title: job.title,
      text: texts(job.prompt, job.branch),
      state: job.status,
      at: job.updatedAt,
    })),
    ...inputs.tasks.map((task): Draft => ({
      kind: 'run',
      id: task.id,
      originRef: task.originRef,
      title: task.title,
      text: texts(task.originTitle, task.originSummary, task.dispatchReason, task.branch),
      state: task.status,
      at: task.updatedAt,
      agentId: task.agentId,
    })),
  ];
}

export function searchRecords(inputs: SearchInputs): SearchRecord[] {
  const place = placer(inputs);
  return [
    ...ticketRecords(inputs),
    ...prRecords(inputs),
    ...planRecords(inputs),
    ...askRecords(inputs),
    ...decisionRecords(inputs),
    ...findingRecords(inputs),
    ...evidenceRecords(inputs),
    ...writtenRecords(inputs),
    ...workRecords(inputs),
  ].map(({ originRef, agentId = null, ...draft }) => ({ ...draft, ...place(originRef), agentId }));
}
