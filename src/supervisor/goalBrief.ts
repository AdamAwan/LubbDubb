import { issueOriginRef } from '../issueOrigins.js';
import { liveParts } from '../plans/partGroup.js';
import { prState } from '../pr/prHealth.js';
import type { Store } from '../store/store.js';
import { isActiveTask } from '../tasks.js';
import { prGoals } from './sources.js';

// → docs/spec/02-supervisor.md#the-wake

const BODY_MAX = 700;

/** What a wake message says about the goal itself, so a turn can usually choose without `goal_read`. */
export interface GoalBrief {
  title: string | null;
  state: string | null;
  labels: string[];
  body: string;
  plan: { status: string; parts: { slug: string; title: string; status: string }[] } | null;
  pullRequests: { number: number; state: string; ci: string; title: string }[];
  workers: { title: string; status: string }[];
  proofPlan: { version: number; status: string; items: number } | null;
  evidence: number;
  watch: { startedAt: string; limitAt: string | null } | null;
}

function planBrief(store: Store, goal: number): GoalBrief['plan'] {
  const plan = store.plans.getPlanByOrigin(issueOriginRef('root', goal));
  if (plan === null) return null;
  const parts = liveParts(store.plans.listPlanParts(plan.id));
  return { status: plan.status, parts: parts.map((p) => ({ slug: p.slug, title: p.title, status: p.status })) };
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
    ...postMergeBrief(store, goal),
  };
}

function excerpt(body: string): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  if (flat === '') return '(the ticket has no description)';
  return flat.length > BODY_MAX ? `${flat.slice(0, BODY_MAX)}… (goal_read has the rest)` : flat;
}

export function briefLines(goal: number, brief: GoalBrief): string[] {
  const lines = [
    brief.title === null
      ? `- #${goal}: not in the harness's view of the tracker yet.`
      : `- #${goal} "${brief.title}" — ${brief.state ?? 'unknown'}${brief.labels.length > 0 ? `, labels: ${brief.labels.join(', ')}` : ''}`,
  ];
  if (brief.title !== null) lines.push(`- Ticket: ${excerpt(brief.body)}`);
  lines.push(
    brief.plan === null
      ? '- Plan: none yet.'
      : `- Plan: ${brief.plan.status}; parts: ${brief.plan.parts.map((p) => `${p.slug} (${p.status})`).join(', ') || 'none'}`,
  );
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
  lines.push(
    brief.proofPlan === null
      ? '- Proof plan: none written.'
      : `- Proof plan: v${brief.proofPlan.version}, ${brief.proofPlan.status}, ${brief.proofPlan.items} item(s); ${brief.evidence} reading(s) recorded.`,
  );
  if (brief.watch !== null)
    lines.push(`- Watch: started ${brief.watch.startedAt}, ends ${brief.watch.limitAt ?? 'with no limit'}.`);
  return lines;
}
