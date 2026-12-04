import type { Agent, Issue, IssueRun, IssueSpend, LocalRun, TaskSummary, WorkNode } from '../types.js';
import { issueOriginRole, issueSubtreeNumber, obstacleOriginId } from '../issueOrigins.js';
import { rollUpIssueSpend, roundUsd, unmeasured } from './issueSpend.js';

// → docs/spec/18-observability.md

export type SpendPhase =
  'deliberation' | 'build' | 'ci' | 'landing' | 'evidence' | 'local' | 'obstacle' | 'job' | 'other';

export const PHASE_ORDER: readonly SpendPhase[] = [
  'deliberation',
  'build',
  'ci',
  'landing',
  'evidence',
  'local',
  'obstacle',
  'job',
  'other',
];

const PHASE_COPY: Record<SpendPhase, { label: string; blurb: string }> = {
  deliberation: { label: 'Deliberation', blurb: 'Planning and appraising — deciding what the work is' },
  build: { label: 'Build', blurb: 'The pickup and every part — where a branch is cut and a PR is written' },
  ci: { label: 'CI', blurb: 'Answering a pull request’s failing or blocked checks — what a red pipeline costs' },
  landing: { label: 'Landing', blurb: 'The rest of getting a pull request in — review comments, retargets, the merge' },
  evidence: { label: 'Evidence', blurb: 'Assessing what shipped, and writing the run up' },
  local: { label: 'Local runs', blurb: 'Bringing a goal’s branch up on this machine to look at it' },
  obstacle: {
    label: 'Obstacles',
    blurb: 'Repairs the retired obstacle board dispatched — nothing spends here now, and past spend still reads',
  },
  job: { label: 'Jobs', blurb: 'Work an operator queued directly, rather than a goal the harness picked up' },
  other: { label: 'Unclassified', blurb: 'Runs whose origin names none of the above — see the note below' },
};

const CI_CONCERN = /^pr:\d+:ci(?:-gate)?$/;

interface SpendGoal extends IssueSpend {
  title: string | null;
  byPhase: Record<SpendPhase, number>;
  lastAt: string | null;
}

export function phaseOf(originRef: string | null): SpendPhase {
  if (originRef === null) return 'other';
  if (originRef.startsWith('pr:')) return CI_CONCERN.test(originRef) ? 'ci' : 'landing';
  if (originRef.startsWith('job:')) return 'job';
  if (obstacleOriginId(originRef) !== null) return 'obstacle';
  const issueNumber = issueSubtreeNumber(originRef);
  if (issueNumber === null) return 'other';
  switch (issueOriginRole(issueNumber, originRef)) {
    case 'work':
      return 'build';
    case 'deliberation':
      return 'deliberation';
    case 'evidence':
      return 'evidence';
    default:
      return 'other';
  }
}

export function phaseLabel(phase: SpendPhase): string {
  return PHASE_COPY[phase].label;
}

function zeroPhases(): Record<SpendPhase, number> {
  return { deliberation: 0, build: 0, ci: 0, landing: 0, evidence: 0, local: 0, obstacle: 0, job: 0, other: 0 };
}

function ranAt(agent: Agent): string {
  return agent.endedAt ?? agent.startedAt;
}

interface SpendGoalRollup {
  goals: SpendGoal[];
  unattributedCostUsd: number;
  attribution: Map<string, number | null>;
  localRunAttribution: Map<string, number | null>;
}

function addGoalPhaseCost(
  goalPhases: Map<number, Record<SpendPhase, number>>,
  issueNumber: number,
  phase: SpendPhase,
  cost: number,
): void {
  const byPhase = goalPhases.get(issueNumber) ?? zeroPhases();
  byPhase[phase] = roundUsd(byPhase[phase] + cost);
  goalPhases.set(issueNumber, byPhase);
}

function stampGoalLastAt(goalLastAt: Map<number, string>, issueNumber: number, at: string): void {
  const seen = goalLastAt.get(issueNumber);
  if (seen === undefined || at > seen) goalLastAt.set(issueNumber, at);
}

export function buildSpendGoals(input: {
  agents: readonly Agent[];
  localRuns: readonly LocalRun[];
  tasks: readonly TaskSummary[];
  nodes: readonly WorkNode[];
  issues: readonly Issue[];
  runs: readonly IssueRun[];
}): SpendGoalRollup {
  const { agents, tasks, issues } = input;
  const originOfTask = new Map(tasks.map((t) => [t.id, t.originRef]));
  const titleOfIssue = new Map<number, string>([
    ...input.runs.map((r): [number, string] => [r.issueNumber, r.title]),
    ...issues.map((i): [number, string] => [i.number, i.title]),
  ]);
  const rollup = rollUpIssueSpend({ agents, tasks, nodes: input.nodes, localRuns: input.localRuns });

  const goalPhases = new Map<number, Record<SpendPhase, number>>();
  const goalLastAt = new Map<number, string>();
  for (const agent of agents) {
    if (unmeasured(agent)) continue;
    const issueNumber = rollup.attribution.get(agent.id) ?? null;
    if (issueNumber === null) continue;
    const phase = phaseOf(originOfTask.get(agent.taskId) ?? null);
    addGoalPhaseCost(goalPhases, issueNumber, phase, agent.costUsd ?? 0);
    stampGoalLastAt(goalLastAt, issueNumber, ranAt(agent));
  }
  for (const run of input.localRuns) {
    const issueNumber = rollup.localRunAttribution.get(run.id) ?? null;
    if (issueNumber === null) continue;
    addGoalPhaseCost(goalPhases, issueNumber, 'local', run.costUsd ?? 0);
    stampGoalLastAt(goalLastAt, issueNumber, run.endedAt ?? run.startedAt);
  }

  return {
    goals: [...rollup.byIssue.values()]
      .map((spend) => ({
        ...spend,
        title: titleOfIssue.get(spend.issueNumber) ?? null,
        byPhase: goalPhases.get(spend.issueNumber) ?? zeroPhases(),
        lastAt: goalLastAt.get(spend.issueNumber) ?? null,
      }))
      .sort((a, b) => b.costUsd - a.costUsd || a.issueNumber - b.issueNumber),
    unattributedCostUsd: rollup.unattributedCostUsd,
    attribution: rollup.attribution,
    localRunAttribution: rollup.localRunAttribution,
  };
}
