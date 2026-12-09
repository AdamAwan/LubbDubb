import type { CheckVerdict, StageHolder, StageKey, StageTimes, TaskSummary, Vital } from '../types.js';
import type { AskRecord } from './askRecords.js';
import { quantile, type Stretch } from './agentTime.js';
import { issueBehind } from './issueSpend.js';
import type { Merge } from './insightsVitals.js';

// → docs/spec/25-insights.md#where-the-time-goes

const WORSE_BY = 0.25;
const TOO_FEW = 3;

const STAGES: readonly { stage: StageKey; holder: StageHolder }[] = [
  { stage: 'queued', holder: 'queued' },
  { stage: 'building', holder: 'agent' },
  { stage: 'asks', holder: 'you' },
  { stage: 'checks', holder: 'machines' },
  { stage: 'fixing', holder: 'agent' },
  { stage: 'description', holder: 'you' },
  { stage: 'review', holder: 'you' },
  { stage: 'deploy', holder: 'machines' },
  { stage: 'after_merge', holder: 'agent' },
];

const HOLDERS: readonly StageHolder[] = ['you', 'machines', 'queued', 'agent'];

interface Span {
  from: number;
  to: number;
}

export interface OpenedPr {
  pr: number;
  goal: number | null;
  /** The part the pull request is for, as its work-graph node's parent names it. */
  part: string | null;
  openedAt: number;
}

export interface StageInput {
  now: number;
  stretches: readonly Stretch[];
  goalOfAgent: ReadonlyMap<string, number | null>;
  tasks: readonly TaskSummary[];
  parentOf: ReadonlyMap<string, string | null>;
  asks: readonly AskRecord[];
  merges: readonly Merge[];
  prs: readonly OpenedPr[];
  /** When each part's first description was written. */
  described: ReadonlyMap<string, number>;
  checkVerdicts: readonly CheckVerdict[];
  /** Each goal's arrivals in an environment. */
  arrivals: readonly { goal: number; at: number }[];
}

type Clock = Record<StageKey, number>;

/** One shipped goal's clock, from its first task to reaching an environment, each moment given to one stage. */
export function goalClock(input: StageInput, goal: number, mergedAt: number): Clock {
  const clock = Object.fromEntries(STAGES.map((s) => [s.stage, 0])) as Clock;
  const stretches = input.stretches.filter((s) => s.goal === goal);
  const prs = input.prs.filter((p) => p.goal === goal);
  const prNumbers = new Set(prs.map((p) => p.pr));
  const asks = input.asks.filter((a) => askGoal(input, a) === goal);
  const verdicts = input.checkVerdicts
    .filter((v) => prNumbers.has(v.pr))
    .map((v) => Date.parse(v.at))
    .sort((a, b) => a - b);

  const starts = [
    ...input.tasks.filter((t) => issueBehind(t.originRef, input.parentOf) === goal).map((t) => Date.parse(t.createdAt)),
    ...stretches.map((s) => s.from),
    ...prs.map((p) => p.openedAt),
  ].filter((t) => !Number.isNaN(t) && t < mergedAt);
  if (starts.length === 0) return clock;
  const start = Math.min(...starts);
  const arrived = input.arrivals.filter((a) => a.goal === goal && a.at > mergedAt).map((a) => a.at);
  const end = arrived.length === 0 ? mergedAt : Math.min(...arrived);
  const opened = prs.length === 0 ? null : Math.min(...prs.map((p) => p.openedAt));

  const asked: Span[] = asks.map((a) => ({
    from: Date.parse(a.openedAt),
    to: a.settledAt === null ? input.now : Date.parse(a.settledAt),
  }));
  const describing: Span[] = prs.flatMap((p) => {
    const at = p.part === null ? undefined : input.described.get(p.part);
    return at === undefined ? [] : [{ from: p.openedAt, to: at }];
  });
  const checking: Span[] = [];
  if (opened !== null)
    for (const from of [opened, ...stretches.map((s) => s.to).filter((t) => t > opened)]) {
      const next = verdicts.find((v) => v > from);
      if (next !== undefined) checking.push({ from, to: next });
    }

  const cuts = new Set<number>([start, end, mergedAt]);
  for (const s of [...stretches, ...asked, ...describing, ...checking]) {
    cuts.add(s.from);
    cuts.add(s.to);
  }
  if (opened !== null) cuts.add(opened);
  const edges = [...cuts].filter((t) => t >= start && t <= end).sort((a, b) => a - b);
  const covers = (spans: readonly Span[], t: number): boolean => spans.some((s) => s.from <= t && t < s.to);

  for (let i = 0; i + 1 < edges.length; i++) {
    const a = edges[i]!;
    const b = edges[i + 1]!;
    const t = (a + b) / 2;
    clock[stageAt(t, { stretches, asked, describing, checking, opened, mergedAt }, covers)] += b - a;
  }
  return clock;
}

function stageAt(
  t: number,
  c: {
    stretches: readonly Span[];
    asked: readonly Span[];
    describing: readonly Span[];
    checking: readonly Span[];
    opened: number | null;
    mergedAt: number;
  },
  covers: (spans: readonly Span[], t: number) => boolean,
): StageKey {
  if (covers(c.stretches, t)) {
    if (t >= c.mergedAt) return 'after_merge';
    return c.opened !== null && t >= c.opened ? 'fixing' : 'building';
  }
  if (covers(c.asked, t)) return 'asks';
  if (t >= c.mergedAt) return 'deploy';
  if (covers(c.checking, t)) return 'checks';
  if (covers(c.describing, t)) return 'description';
  if (c.opened !== null && t >= c.opened) return 'review';
  return 'queued';
}

function askGoal(input: StageInput, ask: AskRecord): number | null {
  const byAgent = ask.agentId === null ? null : (input.goalOfAgent.get(ask.agentId) ?? null);
  return byAgent ?? issueBehind(ask.originRef, input.parentOf);
}

/** The clocks of the goals whose last merge in the span falls in it. */
function clocksIn(input: StageInput, span: Span): Clock[] {
  const last = new Map<number, number>();
  for (const m of input.merges) {
    if (m.goal === null || m.at <= span.from || m.at > span.to) continue;
    last.set(m.goal, Math.max(last.get(m.goal) ?? 0, m.at));
  }
  return [...last].map(([goal, at]) => goalClock(input, goal, at)).filter((c) => total(c) > 0);
}

function total(clock: Clock): number {
  return STAGES.reduce((n, s) => n + clock[s.stage], 0);
}

function mean(values: readonly number[]): number | null {
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
}

function holderMs(clock: Clock, holder: StageHolder): number {
  return STAGES.reduce((n, s) => (s.holder === holder ? n + clock[s.stage] : n), 0);
}

function vital(now: number | null, before: number | null): Vital<number> {
  return { now, before, worse: now !== null && before !== null && before > 0 && now > before * (1 + WORSE_BY) };
}

export function buildStageTimes(
  input: StageInput,
  span: { window: Span; before: Span },
  weekStarts: readonly number[],
  weekMs: number,
): StageTimes {
  const now = clocksIn(input, span.window);
  const before = clocksIn(input, span.before);
  const avg = (clocks: readonly Clock[], pick: (c: Clock) => number): number | null => mean(clocks.map(pick));
  return {
    goals: now.length,
    totalMs: vital(avg(now, total), avg(before, total)),
    stages: STAGES.map(({ stage, holder }) => ({
      stage,
      holder,
      ms: vital(
        avg(now, (c) => c[stage]),
        avg(before, (c) => c[stage]),
      ),
      slowMs: quantile(
        now.map((c) => c[stage]),
        0.9,
      ),
    })),
    holders: HOLDERS.map((holder) => ({
      holder,
      ms: vital(
        avg(now, (c) => holderMs(c, holder)),
        avg(before, (c) => holderMs(c, holder)),
      ),
    })),
    weeks: weekStarts.map((w) => {
      const clocks = clocksIn(input, { from: w, to: w + weekMs });
      return {
        weekStart: new Date(w).toISOString(),
        count: clocks.length,
        parts:
          clocks.length < TOO_FEW
            ? null
            : (Object.fromEntries(HOLDERS.map((h) => [h, avg(clocks, (c) => holderMs(c, h)) ?? 0])) as Record<
                StageHolder,
                number
              >),
      };
    }),
  };
}
