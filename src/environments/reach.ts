import type {
  EnvironmentReading,
  GoalEnvironmentReach,
  GoalGroupReach,
  GoalLanding,
  GoalLandingReach,
  Plan,
  PlanPart,
  WorkNode,
} from '../types.js';
import { partOpensPr, partSettled } from '../plans/parts.js';
import { environmentGroups } from './groups.js';
import { unattributedMergesByGoal } from './landings.js';
import type { EnvironmentConfig } from './policy.js';

// → docs/spec/environments.md

interface GoalReachInput {
  goalRef: string;
  landings: GoalLanding[];
  readings: EnvironmentReading[];
  environments: EnvironmentConfig[];
  unattributed: number;
  outstanding: number;
}

export function goalReach(input: GoalReachInput): GoalEnvironmentReach[] {
  return reachRows({
    mine: input.landings.filter((l) => l.goalRef === input.goalRef),
    verdicts: verdictsByEnvironment(input.readings, input.environments),
    environments: input.environments,
    unattributed: input.unattributed,
    outstanding: input.outstanding,
  });
}

type Verdicts = ReadonlyMap<string, ReadonlyMap<string, EnvironmentReading>>;

function reachRows(input: {
  mine: readonly GoalLanding[];
  verdicts: Verdicts;
  environments: readonly EnvironmentConfig[];
  unattributed: number;
  outstanding: number;
}): GoalEnvironmentReach[] {
  const { mine } = input;
  const landings = mine.filter((l) => l.onIntegration !== false);
  const unplaced = mine.length - landings.length;
  const total = landings.length + input.unattributed + input.outstanding;
  return input.environments.map(({ name: environment, arrival }) => {
    const verdicts = input.verdicts.get(environment) ?? new Map<string, EnvironmentReading>();
    let reached = 0;
    let absent = input.outstanding;
    let latest: string | null = null;
    for (const landing of landings) {
      const reading = verdicts.get(landing.sha);
      if (reading?.status === 'reached') {
        reached += 1;
        if (latest === null || reading.observedAt > latest) latest = reading.observedAt;
      } else if (reading?.status === 'absent') absent += 1;
    }
    const unresolved = total - reached - absent;
    return {
      environment,
      status: rollUpReach({ total, reached, unresolved }),
      landed: reached,
      total,
      unplaced,
      at: reached === total && total > 0 ? latest : null,
      opens: arrival?.opens ?? [],
    };
  });
}

/**
 * The declared groups' rows, rolled up over their members. Only a group somebody declared gets
 * one: an ungrouped environment is a band of one and already has its own row, and drawing it
 * twice would be the same reading offered as two.
 * → docs/spec/environments.md#groups
 */
function groupReach(
  environments: readonly EnvironmentConfig[],
  rows: readonly GoalEnvironmentReach[],
): GoalGroupReach[] {
  const byEnvironment = new Map(rows.map((r) => [r.environment, r]));
  const out: GoalGroupReach[] = [];
  for (const band of environmentGroups(environments)) {
    if (!band.declared) continue;
    const members = band.environments.flatMap((name) => byEnvironment.get(name) ?? []);
    if (members.length === 0) continue;
    const reached = members.every((m) => m.status === 'reached');
    let latest: string | null = null;
    for (const m of members) if (m.at !== null && (latest === null || m.at > latest)) latest = m.at;
    out.push({
      group: band.name,
      environments: band.environments,
      status: groupStatus(members),
      landed: Math.min(...members.map((m) => m.landed)),
      total: Math.max(...members.map((m) => m.total)),
      at: reached ? latest : null,
      opens: members[0]?.opens ?? [],
    });
  }
  return out;
}

function groupStatus(members: readonly GoalEnvironmentReach[]): GoalGroupReach['status'] {
  if (members.every((m) => m.status === 'reached')) return 'reached';
  if (members.some((m) => m.status === 'reached' || m.status === 'partial')) return 'partial';
  return members.some((m) => m.status === 'unknown') ? 'unknown' : 'absent';
}

/**
 * The same landings {@link goalReach} counts, one row each, with what every environment's
 * probe said about them. The rollup is the AND across these rows, so a goal short of an
 * environment has this to say which landing is holding it — and an `unplaced` row says the
 * goal can never get there at all. Read off the same two lists, so a row and the count over
 * it cannot disagree. → docs/spec/environments.md
 */
function landingReach(mine: readonly GoalLanding[], byEnvironment: Verdicts): GoalLandingReach[] {
  return mine.map((landing) => {
    const reach: Record<string, EnvironmentReading['status']> = {};
    for (const [name, verdicts] of byEnvironment) {
      const reading = verdicts.get(landing.sha);
      if (reading !== undefined) reach[name] = reading.status;
    }
    return { prNumber: landing.prNumber, sha: landing.sha, reach, unplaced: landing.onIntegration === false };
  });
}

interface GoalReach {
  goalRef: string;
  environments: GoalEnvironmentReach[];
  /** The declared groups' roll-ups over those rows. Empty where no environment declares a group. */
  groups: GoalGroupReach[];
  landings: GoalLandingReach[];
  /** The merges counted into `total` that are no landing yet, by pull request number. */
  unattributed: number[];
}

export function allGoalReach(input: {
  landings: GoalLanding[];
  readings: EnvironmentReading[];
  nodes: WorkNode[];
  landed: ReadonlySet<number>;
  plans: Plan[];
  parts: PlanPart[];
  environments: EnvironmentConfig[];
  held?: ReadonlySet<string>;
}): GoalReach[] {
  const goalRefs = new Set(input.landings.map((l) => l.goalRef));
  for (const node of input.nodes) if (node.kind === 'issue') goalRefs.add(node.ref);
  for (const goalRef of input.held ?? []) goalRefs.add(goalRef);
  const unattributedByGoal = unattributedMergesByGoal(input.nodes, input.landed);
  const verdicts = verdictsByEnvironment(input.readings, input.environments);
  const owed = partsOwedByGoal(input.plans, input.parts);
  const landingsByGoal = new Map<string, GoalLanding[]>();
  for (const l of input.landings) {
    const mine = landingsByGoal.get(l.goalRef);
    if (mine === undefined) landingsByGoal.set(l.goalRef, [l]);
    else mine.push(l);
  }
  const out: GoalReach[] = [];
  for (const goalRef of goalRefs) {
    const unattributedPrs = unattributedByGoal.get(goalRef) ?? [];
    const unattributed = unattributedPrs.length;
    const mine = landingsByGoal.get(goalRef) ?? [];
    if (unattributed === 0 && mine.length === 0 && input.held?.has(goalRef) !== true) continue;
    const outstanding = owed.get(goalRef) ?? 0;
    const environments = reachRows({ mine, verdicts, environments: input.environments, unattributed, outstanding });
    out.push({
      goalRef,
      environments,
      groups: groupReach(input.environments, environments),
      landings: landingReach(mine, verdicts),
      unattributed: unattributedPrs,
    });
  }
  return out;
}

function partsOwedByGoal(plans: Plan[], parts: PlanPart[]): Map<string, number> {
  const goalOfPlan = new Map(plans.filter((p) => p.status !== 'abandoned').map((p) => [p.id, p.originRef]));
  const out = new Map<string, number>();
  for (const part of parts) {
    const goal = goalOfPlan.get(part.planId);
    if (goal === undefined) continue;
    if (part.status === 'retired' || partSettled(part)) continue;
    if (!partOpensPr(part)) continue;
    out.set(goal, (out.get(goal) ?? 0) + 1);
  }
  return out;
}

export function rollUpReach(counts: {
  total: number;
  reached: number;
  unresolved: number;
}): GoalEnvironmentReach['status'] {
  if (counts.total === 0) return 'absent';
  if (counts.reached === counts.total) return 'reached';
  if (counts.reached > 0) return 'partial';
  return counts.unresolved > 0 ? 'unknown' : 'absent';
}

function verdictsByEnvironment(
  readings: readonly EnvironmentReading[],
  environments: readonly EnvironmentConfig[],
): Map<string, Map<string, EnvironmentReading>> {
  const out = new Map(environments.map(({ name }) => [name, new Map<string, EnvironmentReading>()] as const));
  for (const r of readings) out.get(r.environment)?.set(r.sha, r);
  return out;
}
