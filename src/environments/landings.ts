import { issueOriginRef } from '../issueOrigins.js';
import { prGoalIndex } from '../graph/prGoals.js';
import type { GoalLanding, PullRequest, WorkNode, WorldSnapshot } from '../types.js';
import { issueForPr } from '../pr/prIssue.js';
import { prState } from '../pr/prHealth.js';
import { prNumberOf } from '../primitives.js';

// → docs/spec/environments.md

interface LandingToRecord {
  prNumber: number;
  goalRef: string;
  sha: string;
  mergedAt: string | null;
  onIntegration: boolean | null;
}

interface LandingSweepInput {
  world: WorldSnapshot;
  nodes: WorkNode[];
  landed: ReadonlySet<number>;
  integrationBranch: string;
}

export function unrecordedLandings(input: LandingSweepInput): LandingToRecord[] {
  const goals = prGoalIndex(input.nodes);
  const pulls = pullsByNumber(input.world);
  const { carrierOf } = stackOf(input, pulls);
  const out: LandingToRecord[] = [];
  for (const pr of mergedPulls(input.world)) {
    if (input.landed.has(pr.number)) continue;
    if (pr.mergeCommitSha === undefined || pr.mergeCommitSha === '') continue;
    const offIntegration = pr.baseBranch !== undefined && pr.baseBranch !== input.integrationBranch;
    if (offIntegration && carrierOf(pr.number) !== null) continue;
    const goalRef = goals.get(pr.number) ?? issueRefFor(pr, input.world);
    if (goalRef === null) continue;
    const onIntegration = offIntegration ? false : null;
    out.push({ prNumber: pr.number, goalRef, sha: pr.mergeCommitSha, mergedAt: pr.closedAt ?? null, onIntegration });
  }
  return out;
}

interface CarrySweepInput {
  world: WorldSnapshot;
  nodes: WorkNode[];
  landings: GoalLanding[];
  integrationBranch: string;
}

export function carriedLandings(input: CarrySweepInput): LandingToRecord[] {
  const goals = prGoalIndex(input.nodes);
  const landings = new Map(input.landings.map((l) => [l.prNumber, l]));
  const pulls = pullsByNumber(input.world);
  const stack = stackOf(input, pulls);
  const out: LandingToRecord[] = [];
  for (const number of stack.merged) {
    const own = landings.get(number);
    if (own !== undefined && own.onIntegration !== false) continue;
    const first = stack.carrierOf(number);
    if (first === null || mergedAfter(pulls.get(number), pulls.get(first))) continue;
    const carrier = carrierLanding(first, landings, stack.carrierOf, stack.merged.size);
    if (carrier === undefined || carrier.sha === own?.sha) continue;
    const pr = pulls.get(number);
    const goalRef = own?.goalRef ?? goals.get(number) ?? (pr === undefined ? null : issueRefFor(pr, input.world));
    if (goalRef === null) continue;
    out.push({
      prNumber: number,
      goalRef,
      sha: carrier.sha,
      onIntegration: carrier.onIntegration,
      mergedAt: carrier.mergedAt,
    });
  }
  return out;
}

function pullsByNumber(world: WorldSnapshot): Map<number, PullRequest> {
  const out = new Map<number, PullRequest>();
  for (const pr of allPulls(world)) if (!out.has(pr.number)) out.set(pr.number, pr);
  return out;
}

function stackOf(
  input: Pick<CarrySweepInput, 'world' | 'nodes' | 'integrationBranch'>,
  pulls: ReadonlyMap<number, PullRequest>,
): { merged: Set<number>; carrierOf: (number: number) => number | null } {
  const byBranch = new Map<string, PullRequest>();
  for (const pr of pulls.values()) {
    if (prState(pr) === 'closed') continue;
    const held = byBranch.get(pr.branch);
    if (held === undefined || prState(pr) === 'merged') byBranch.set(pr.branch, pr);
  }
  const graphBase = new Map<number, number>();
  const merged = new Set<number>();
  for (const pr of pulls.values()) if (prState(pr) === 'merged') merged.add(pr.number);
  for (const node of input.nodes) {
    const number = node.kind === 'pr' ? prNumberOf(node.ref) : null;
    if (number === null) continue;
    if (node.status === 'merged') merged.add(number);
    const base = node.baseRef === null ? null : prNumberOf(node.baseRef);
    if (base !== null) graphBase.set(number, base);
  }
  const goals = prGoalIndex(input.nodes);
  const goalWork = (number: number): boolean => {
    if (goals.has(number)) return true;
    const pr = pulls.get(number);
    return pr !== undefined && issueRefFor(pr, input.world) !== null;
  };
  const carrierOf = (number: number): number | null => {
    const base = pulls.get(number)?.baseBranch;
    if (base === input.integrationBranch) return null;
    const viaWorld = base === undefined ? undefined : byBranch.get(base)?.number;
    const carrier = viaWorld ?? graphBase.get(number) ?? null;
    return carrier !== null && goalWork(carrier) ? carrier : null;
  };
  return { merged, carrierOf };
}

function carrierLanding(
  first: number,
  landings: ReadonlyMap<number, GoalLanding>,
  carrierOf: (number: number) => number | null,
  limit: number,
): GoalLanding | undefined {
  let current: number | null = first;
  for (let hops = 0; current !== null && hops <= limit; hops += 1) {
    const held = landings.get(current);
    if (held !== undefined && held.onIntegration !== false) return held;
    current = carrierOf(current);
  }
  return undefined;
}

function mergedAfter(pr: PullRequest | undefined, carrier: PullRequest | undefined): boolean {
  if (pr?.closedAt === undefined || carrier?.closedAt === undefined || prState(carrier) !== 'merged') return false;
  return pr.closedAt > carrier.closedAt;
}

export function unattributedMerges(goalRef: string, nodes: WorkNode[], landed: ReadonlySet<number>): number {
  return unattributedMergesByGoal(nodes, landed).get(goalRef)?.length ?? 0;
}

/** Every goal's {@link unattributedMerges}, by pull request number, read off one walk of the graph. */
export function unattributedMergesByGoal(nodes: WorkNode[], landed: ReadonlySet<number>): Map<string, number[]> {
  const goals = prGoalIndex(nodes);
  const out = new Map<string, number[]>();
  for (const node of nodes) {
    if (node.kind !== 'pr' || node.status !== 'merged' || node.baseRef !== null) continue;
    const number = prNumberOf(node.ref);
    if (number === null || landed.has(number)) continue;
    const goal = goals.get(number);
    if (goal === undefined) continue;
    const held = out.get(goal);
    if (held === undefined) out.set(goal, [number]);
    else held.push(number);
  }
  return out;
}

function mergedPulls(world: WorldSnapshot): PullRequest[] {
  return allPulls(world).filter((pr) => prState(pr) === 'merged');
}

function allPulls(world: WorldSnapshot): PullRequest[] {
  return [...world.pullRequests, ...(world.closedPullRequests ?? [])];
}

function issueRefFor(pr: PullRequest, world: WorldSnapshot): string | null {
  const issue = issueForPr(pr, world.issues);
  return issue === null ? null : issueOriginRef('root', issue.number);
}

/** A goal's landed commits on the integration branch. → docs/spec/environments.md#what-counts-as-a-landing */
export function landedCommits(landings: readonly GoalLanding[], goalRef: string): string[] {
  return landings.filter((l) => l.goalRef === goalRef && l.onIntegration !== false).map((l) => l.sha);
}

/** The instant the goal's last pull request merged, or null while none has. → docs/spec/post-merge.md#the-post-deploy-watch */
export function goalMergedAt(landings: readonly GoalLanding[], goalRef: string): number | null {
  let last: number | null = null;
  for (const l of landings) {
    if (l.goalRef !== goalRef || l.onIntegration === false) continue;
    const at = Date.parse(l.mergedAt ?? l.recordedAt);
    if (Number.isFinite(at) && (last === null || at > last)) last = at;
  }
  return last;
}

/** The pull requests recorded as a goal's landings, each with its title where the world still holds it. */
export function goalMergedPrs(
  goalRef: string,
  landings: readonly GoalLanding[],
  world: WorldSnapshot | null,
): { number: number; title: string | null }[] {
  const pulls = world === null ? new Map<number, PullRequest>() : pullsByNumber(world);
  const numbers = new Set(landings.filter((l) => l.goalRef === goalRef).map((l) => l.prNumber));
  return [...numbers].map((number) => ({ number, title: pulls.get(number)?.title ?? null }));
}
