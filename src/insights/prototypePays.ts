import { partOrigin, planIssueNumber } from '../plans/parts.js';
import { planOrigin } from '../plans/planning.js';
import type { CheckVerdict, Plan, PlanPart, PrototypeGroup, PrototypePays, SendBack } from '../types.js';
import { median } from './agentTime.js';
import type { OpenedPr } from './stageTime.js';

// → docs/spec/planning.md#whether-it-pays

export interface PrototypePaysInput {
  plans: readonly Plan[];
  parts: readonly PlanPart[];
  prototyped: ReadonlySet<string>;
  tasks: readonly { originRef: string | null; createdAt: string }[];
  prs: readonly OpenedPr[];
  sendBacks: readonly SendBack[];
  checkVerdicts: readonly CheckVerdict[];
  /** Interface-change notes per pad, `issue:<n>`. */
  interfaceChanges: ReadonlyMap<string, number>;
}

function firstByOrigin(tasks: PrototypePaysInput['tasks']): Map<string, number> {
  const first = new Map<string, number>();
  for (const t of tasks) {
    if (t.originRef === null) continue;
    const at = Date.parse(t.createdAt);
    const seen = first.get(t.originRef);
    if (seen === undefined || at < seen) first.set(t.originRef, at);
  }
  return first;
}

function reviewRoundsByPr(sendBacks: readonly SendBack[]): Map<number, number> {
  const rounds = new Map<number, number>();
  for (const s of sendBacks) {
    if (s.kind !== 'review_changes') continue;
    const pr = Number(/^pr:(\d+):/.exec(s.ref)?.[1] ?? NaN);
    if (!Number.isNaN(pr)) rounds.set(pr, (rounds.get(pr) ?? 0) + 1);
  }
  return rounds;
}

function failedCiByPr(verdicts: readonly CheckVerdict[]): Map<number, number> {
  const failed = new Map<number, Set<string>>();
  for (const v of verdicts) {
    if (v.status !== 'failing') continue;
    const set = failed.get(v.pr) ?? new Set<string>();
    set.add(`${v.headSha}:${v.check}`);
    failed.set(v.pr, set);
  }
  return new Map([...failed].map(([pr, set]) => [pr, set.size]));
}

function mean(values: readonly number[]): number | null {
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
}

interface Readings {
  plans: number;
  parts: number;
  planMs: number[];
  buildMs: number[];
  reviewRounds: number[];
  failedCi: number[];
  interfaceChanges: number[];
}

function empty(): Readings {
  return { plans: 0, parts: 0, planMs: [], buildMs: [], reviewRounds: [], failedCi: [], interfaceChanges: [] };
}

function group(r: Readings): PrototypeGroup {
  return {
    plans: r.plans,
    parts: r.parts,
    planMs: median(r.planMs),
    buildMs: median(r.buildMs),
    reviewRounds: mean(r.reviewRounds),
    failedCi: mean(r.failedCi),
    interfaceChanges: mean(r.interfaceChanges),
  };
}

function firstOpened(prs: readonly OpenedPr[]): Map<string, OpenedPr> {
  const opened = new Map<string, OpenedPr>();
  for (const pr of prs) {
    if (pr.part === null) continue;
    const seen = opened.get(pr.part);
    if (seen === undefined || pr.openedAt < seen.openedAt) opened.set(pr.part, pr);
  }
  return opened;
}

function liveByPlan(parts: readonly PlanPart[]): Map<string, PlanPart[]> {
  const byPlan = new Map<string, PlanPart[]>();
  for (const p of parts) {
    if (p.status !== 'retired') byPlan.set(p.planId, [...(byPlan.get(p.planId) ?? []), p]);
  }
  return byPlan;
}

interface Lookups {
  first: Map<string, number>;
  opened: Map<string, OpenedPr>;
  rounds: Map<number, number>;
  failed: Map<number, number>;
}

function readPart(side: Readings, origin: string, part: PlanPart, look: Lookups): void {
  const opened = look.opened.get(origin);
  const pr = part.prNumber ?? opened?.pr ?? null;
  if (pr === null) return;
  const started = look.first.get(origin);
  if (started !== undefined && opened !== undefined) side.buildMs.push(Math.max(0, opened.openedAt - started));
  side.reviewRounds.push(look.rounds.get(pr) ?? 0);
  side.failedCi.push(look.failed.get(pr) ?? 0);
}

export function buildPrototypePays(input: PrototypePaysInput): PrototypePays {
  const look: Lookups = {
    first: firstByOrigin(input.tasks),
    opened: firstOpened(input.prs),
    rounds: reviewRoundsByPr(input.sendBacks),
    failed: failedCiByPr(input.checkVerdicts),
  };
  const partsOf = liveByPlan(input.parts);
  const sides = { with: empty(), without: empty() };
  for (const plan of input.plans) {
    const goal = planIssueNumber(plan.originRef);
    const parts = partsOf.get(plan.id) ?? [];
    if (goal === null || parts.length < 2) continue;
    const side = input.prototyped.has(plan.id) ? sides.with : sides.without;
    side.plans += 1;
    side.parts += parts.length;
    side.interfaceChanges.push(input.interfaceChanges.get(`issue:${goal}`) ?? 0);
    const planned = look.first.get(planOrigin(goal));
    if (planned !== undefined) side.planMs.push(Math.max(0, Date.parse(plan.createdAt) - planned));
    for (const part of parts) readPart(side, partOrigin(goal, part.slug), part, look);
  }
  return { with: group(sides.with), without: group(sides.without) };
}
