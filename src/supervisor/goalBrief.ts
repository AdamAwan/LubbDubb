import { supervisorMark } from '../escalation/context.js';
import { issueOriginRef } from '../issueOrigins.js';
import { liveParts } from '../plans/partGroup.js';
import { prState } from '../pr/prHealth.js';
import { deciderLabel, planProposalRef, readProposedAct } from '../proposals/proposals.js';
import type { Store } from '../store/store.js';
import { isActiveTask } from '../tasks.js';
import type { Escalation, Plan, PullRequest } from '../types.js';
import { roundCovered, standingReviewDecision } from '../dispatcher/reviewRounds.js';
import { supervisorMenus } from './menus.js';
import { goalAmendments, type GoalAmendment } from '../plans/amendmentCards.js';
import { goalOfOrigin, prGoals } from './sources.js';

// → docs/spec/supervisor.md#the-wake

const BODY_MAX = 700;
const ASK_MAX = 120;

/** What a wake message says about the goal itself, so a turn can usually choose without `goal_read`. */
export interface GoalBrief {
  title: string | null;
  state: string | null;
  labels: string[];
  body: string;
  plan: {
    status: string;
    parts: { slug: string; title: string; status: string }[];
    released: { by: string; at: string } | null;
  } | null;
  pullRequests: { number: number; state: string; ci: string; title: string }[];
  workers: { title: string; status: string }[];
  shelved?: { title: string; status: string; question: string }[];
  asks: { type: string; prompt: string }[];
  proofPlan: { version: number; status: string; items: number } | null;
  evidence: number;
  watch: { startedAt: string; limitAt: string | null } | null;
  /** Each open pull request's newest preview decision. → docs/spec/previews.md#when-it-is-asked */
  previews?: PreviewBrief[];
  /** The review round across the goal's open pull requests, where it has one. → docs/spec/review-across-parts.md#the-wake */
  review?: { prs: number[]; threads: number; covered: boolean } | null;
  /** Each pending amendment to the running plan, with the card it is on or none. → docs/spec/supervisor.md#the-wake */
  amendments?: GoalAmendment[];
}

interface PreviewBrief {
  pr: number;
  head: string | null;
  decision: { worth: boolean; why: string; head: string | null; run: string | null } | null;
}

function previewBriefs(store: Store, goal: number, prs: readonly PullRequest[]): PreviewBrief[] {
  const newest = store.localQueue.previews.newestForGoal(goal);
  return prs
    .filter((pr) => prState(pr) === 'open')
    .map((pr) => {
      const p = newest.find((d) => d.pr === pr.number);
      const entry = p?.entry == null ? null : store.localQueue.get(p.entry);
      return {
        pr: pr.number,
        head: pr.headSha ?? null,
        decision:
          p === undefined
            ? null
            : {
                worth: p.worth,
                why: p.why,
                head: p.head,
                run: p.skipped !== null ? `not run: ${p.skipped}` : (entry?.status ?? null),
              },
      };
    });
}

function reviewBrief(store: Store, goal: number): GoalBrief['review'] {
  const round = supervisorMenus(store).roundFor(goal);
  if (round === null) return null;
  const covered = roundCovered(round, standingReviewDecision(store, goal));
  return { prs: round.prs, threads: round.threads.length, covered };
}

function planBrief(store: Store, goal: number): GoalBrief['plan'] {
  const plan = store.plans.getPlanByOrigin(issueOriginRef('root', goal));
  if (plan === null) return null;
  const parts = liveParts(store.plans.listPlanParts(plan.id));
  return {
    status: plan.status,
    parts: parts.map((p) => ({ slug: p.slug, title: p.title, status: p.status })),
    released: releaseOf(store, plan),
  };
}

function releaseOf(store: Store, plan: Plan): { by: string; at: string } | null {
  if (plan.status !== 'active' && plan.status !== 'complete') return null;
  const accepted = store.escalations.acceptedPlanProposals(planProposalRef(plan.originRef)).find((p) => {
    const read = readProposedAct(p);
    return read.ok && read.act.kind === 'plan' && read.act.planId === plan.id;
  });
  return accepted?.decidedAt ? { by: deciderLabel(accepted.decidedBy), at: accepted.decidedAt } : null;
}

/** A goal's plan as a feature supervisor reads it beside the goal: its status, and who released it. */
export function goalPlanState(store: Store, goal: number): { text: string; released: boolean } | null {
  const plan = planBrief(store, goal);
  if (plan === null) return null;
  if (plan.released === null) return { text: `plan ${plan.status}`, released: false };
  return { text: `plan ${plan.status}, released by ${plan.released.by} at ${plan.released.at}`, released: true };
}

function planLine(plan: NonNullable<GoalBrief['plan']>): string {
  const parts = plan.parts.map((p) => `${p.slug} (${p.status})`).join(', ') || 'none';
  const released = plan.released
    ? ` — released by ${plan.released.by} at ${plan.released.at}, so every part is released work; a gate your notes still hold on it is stale`
    : '';
  return `- Plan: ${plan.status}; parts: ${parts}${released}`;
}

function postMergeBrief(store: Store, goal: number): Pick<GoalBrief, 'proofPlan' | 'evidence' | 'watch'> {
  const proof = store.supervisor.newestProofPlan(goal);
  const supervisor = store.supervisor.get(goal);
  const startedAt = supervisor?.watchStartedAt ?? null;
  return {
    proofPlan: proof === null ? null : { version: proof.version, status: proof.status, items: proof.items.length },
    evidence: store.supervisor.listEvidence(goal).length,
    watch: startedAt === null ? null : { startedAt, limitAt: supervisor?.watchLimitAt ?? null },
  };
}

/**
 * The open escalations that belong to the goal: its supervisor raised them for it, or their task or origin is
 * in its subtree or on a pull request it delivers.
 */
export function openAsksOnGoal(store: Store, goal: number): Escalation[] {
  let prGoal: ((pr: number) => number | null) | null = null;
  const goalOf = (pr: number): number | null =>
    (prGoal ??= prGoals(store, store.world.getWorldBaseline() ?? { issues: [] }))(pr);
  return store.escalations.listOpenEscalations().filter((e) => {
    if (supervisorMark(e.context)?.goal === goal) return true;
    const task = e.taskId === null ? null : store.tasks.getTask(e.taskId);
    return goalOfOrigin(task?.originRef ?? e.context.originRef ?? null, goalOf) === goal;
  });
}

function operatorAsks(store: Store, goal: number): GoalBrief['asks'] {
  return openAsksOnGoal(store, goal)
    .filter((e) => supervisorMark(e.context) === null)
    .map((e) => ({ type: e.type, prompt: e.prompt }));
}

export function goalBrief(store: Store, goal: number): GoalBrief {
  const world = store.world.getWorldBaseline();
  const issue = world?.issues.find((i) => i.number === goal) ?? null;
  const goalOf = prGoals(store, world ?? { issues: [] });
  const prs = world === null ? [] : [...world.pullRequests, ...(world.closedPullRequests ?? [])];
  const mine = prs.filter((pr) => goalOf(pr.number) === goal);
  const workers = store.tasks
    .listGoalTasks(
      issueOriginRef('root', goal),
      mine.map((pr) => `pr:${pr.number}`),
    )
    .filter(isActiveTask);
  return {
    title: issue?.title ?? null,
    state: issue?.state ?? null,
    labels: issue?.labels ?? [],
    body: (issue?.body ?? '').trim(),
    plan: planBrief(store, goal),
    pullRequests: mine.map((pr) => ({ number: pr.number, state: prState(pr), ci: pr.ciStatus, title: pr.title })),
    workers: workers.map((t) => ({ title: t.title.split('\n')[0] ?? t.title, status: t.status })),
    shelved: store.shelves.open(goal).map((s) => ({
      title: store.tasks.getTask(s.taskId)?.title.split('\n')[0] ?? s.originRef,
      status: s.status === 'answered' ? 'answered, resume queued' : 'awaiting the operator',
      question: s.question,
    })),
    asks: operatorAsks(store, goal),
    ...postMergeBrief(store, goal),
    previews: previewBriefs(store, goal, mine),
    review: reviewBrief(store, goal),
    amendments: goalAmendments(store, goal),
  };
}

function excerpt(body: string): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  if (flat === '') return '(the ticket has no description)';
  return flat.length > BODY_MAX ? `${flat.slice(0, BODY_MAX)}… (goal_read has the rest)` : flat;
}

function shortened(prompt: string): string {
  const flat = prompt.replace(/\s+/g, ' ').trim();
  return flat.length > ASK_MAX ? `${flat.slice(0, ASK_MAX)}…` : flat;
}

export function briefLines(goal: number, brief: GoalBrief): string[] {
  const lines = [
    brief.title === null
      ? `- #${goal}: not in the harness's view of the tracker yet.`
      : `- #${goal} "${brief.title}" — ${brief.state ?? 'unknown'}${brief.labels.length > 0 ? `, labels: ${brief.labels.join(', ')}` : ''}`,
  ];
  if (brief.title !== null) lines.push(`- Ticket: ${excerpt(brief.body)}`);
  lines.push(brief.plan === null ? '- Plan: none yet.' : planLine(brief.plan));
  lines.push(
    brief.pullRequests.length === 0
      ? '- Pull requests: none.'
      : `- Pull requests: ${brief.pullRequests.map((p) => `#${p.number} ${p.state}, CI ${p.ci}`).join('; ')}`,
  );
  lines.push(
    brief.workers.length === 0
      ? '- Workers on it now: none.'
      : `- Workers on it now: ${brief.workers.map((w) => `${w.title} (${w.status})`).join('; ')}`,
  );
  if (brief.shelved !== undefined && brief.shelved.length > 0)
    lines.push(
      `- Shelved workers: ${brief.shelved.map((w) => `${w.title} (${w.status}) asked "${shortened(w.question)}"`).join('; ')}`,
    );
  lines.push(
    brief.asks.length === 0
      ? '- Waiting on the operator: nothing.'
      : `- Waiting on the operator: ${brief.asks.map((a) => `${a.type} "${shortened(a.prompt)}"`).join('; ')}`,
  );
  if (brief.review != null) lines.push(`- Review across your pull requests: ${reviewText(brief.review)}`);
  for (const a of brief.amendments ?? []) lines.push(amendmentLine(a));
  return [...lines, ...afterMergeLines(brief)];
}

function amendmentLine(a: GoalAmendment): string {
  const head = `- Plan amendment ${a.id} (by the ${a.author}, "${shortened(a.note)}"):`;
  if (a.card !== null) return `${head} on the operator's card ${a.card}, unanswered.`;
  if (a.author === 'operator')
    return `${head} NO card yet — the harness raises it on the next cycle without a pick; nobody has been asked until then.`;
  return `${head} NO card — nobody has been asked. Pick its \`propose_plan_amendment\` move to put it to the operator; until you do, nothing waits on them for it.`;
}

function reviewText(r: NonNullable<GoalBrief['review']>): string {
  const where = `${r.threads} unhandled thread(s) across ${r.prs.map((n) => `#${n}`).join(', ')}`;
  if (r.covered) return `${where}, covered by your review decisions; the review moves can run.`;
  return (
    `${where}, not covered by your review decisions, so every review move is held. Read every thread on every one ` +
    'of them (goal_read), decide each point that spans more than one pull request once, and call review_decide.'
  );
}

function afterMergeLines(brief: GoalBrief): string[] {
  const lines = [
    brief.proofPlan === null
      ? '- Proof plan: none written.'
      : `- Proof plan: v${brief.proofPlan.version}, ${brief.proofPlan.status}, ${brief.proofPlan.items} item(s); ${brief.evidence} reading(s) recorded.`,
  ];
  if (brief.watch !== null)
    lines.push(`- Watch: started ${brief.watch.startedAt}, ends ${brief.watch.limitAt ?? 'with no limit'}.`);
  for (const p of brief.previews ?? []) lines.push(`- Preview of #${p.pr}: ${previewText(p)}`);
  return lines;
}

function previewText(p: PreviewBrief): string {
  const d = p.decision;
  if (d === null)
    return 'not decided. Call preview_decide: is it worth running locally for screenshots and a video? This is apart from the proof plan.';
  const said = `${d.worth ? 'yes' : 'no'} — ${d.why}${d.worth && d.run !== null ? ` (${d.run})` : ''}`;
  if (d.head !== null && p.head !== null && d.head !== p.head)
    return `${said}; decided on ${d.head.slice(0, 7)}, the branch is now at ${p.head.slice(0, 7)}. Decide again only if the push changed what a person would see.`;
  return said;
}
