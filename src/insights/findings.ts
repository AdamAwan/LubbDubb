import type {
  AdviceRecord,
  CheckVerdict,
  FineCheck,
  Finding,
  FindingAction,
  FindingActed,
  FindingCheck,
  FindingCost,
  LabelUse,
  McpCall,
  SendBack,
  StackPoint,
  UsageEvent,
} from '../types.js';
import type { AllowanceProjection } from './allowanceRunway.js';
import { snoozedWithin, type AskRecord } from './askRecords.js';
import { clippedMs, within, type Stretch } from './agentTime.js';
import type { GoalFacts } from './insightsEffort.js';
import type { Merge } from './insightsVitals.js';
import { roundUsd } from './issueSpend.js';
import { action, line, type Detected, type Draft } from './findingParts.js';
import { gapRepeats, otherOverused } from './labelFindings.js';
import { flakyCheck, type ChecksIgnored } from './flakyChecks.js';
import { adviceDeclined } from './advice.js';
import { shippedUnchecked, type ProofFacts } from './shippedChecked.js';
import { triageMissed, type AimedThread } from './triageAim.js';

// → docs/spec/insights.md#findings

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const ASK_WAIT_UP_BY = 0.25;
const ASK_WAIT_UP_MS = HOUR;
const OVER_RANK_FACTOR = 2;
const OVER_RANK_MIN_MS = HOUR;
const MODULE_BUGS_UP_BY = 0.5;
const MODULE_BUGS_MIN_MS = 2 * HOUR;
const REVIEW_RISING_WEEKS = 3;
const REVIEW_MIN_MS = HOUR;
const HOLDING_MS = 14 * DAY;
const MAX_ACTIONS = 3;
const UNLABELLED = 'unlabelled';

interface Span {
  from: number;
  to: number;
}

export interface FindingsInput extends ChecksIgnored {
  now: number;
  window: Span;
  before: Span;
  stretches: readonly Stretch[];
  events: readonly UsageEvent[];
  goalOfAgent: ReadonlyMap<string, number | null>;
  asks: readonly AskRecord[];
  askWait: { now: number | null; before: number | null };
  allowance: AllowanceProjection | null;
  facts: GoalFacts;
  firstSendBack: ReadonlyMap<number, number>;
  merges: readonly Merge[];
  sendBacks: readonly SendBack[];
  /** The window's calls only. */
  mcpCalls: readonly McpCall[];
  /** Resources a delivered goal asked a person for, still open and with no file, as of now. */
  missingResources: readonly MissingResource[];
  /** The review-comments trend's weekly stacks, oldest first, the last being the window. */
  reviewStacks: readonly StackPoint[];
  /** The window's label uses, every question. */
  labelUses: readonly LabelUse[];
  /** Check verdicts from before the window too, so a red before it and a green in it count. */
  checkVerdicts: readonly CheckVerdict[];
  /** Every suggestion a supervisor put to a person since the week before the window. */
  advice: readonly AdviceRecord[];
  proof: ProofFacts;
  /** Bug and security review threads, with whether the answers pointed at them. */
  aimed: readonly AimedThread[];
  acted: (subject: string) => FindingActed | null;
}

export interface MissingResource {
  originRef: string;
  goal: number | null;
  name: string;
  askedAt: string;
}

interface Check {
  key: FindingCheck;
  fine: string;
  detect: (input: FindingsInput) => Detected;
}

const CHECKS: readonly Check[] = [
  { key: 'ask_wait', fine: 'Asks waiting on you longer than the week before.', detect: askWait },
  {
    key: 'goal_over_rank',
    fine: 'A goal holding over twice the agent time of a goal ranked above it.',
    detect: goalOverRank,
  },
  { key: 'module_bugs', fine: 'Bug fixes in one module rising on the week before.', detect: moduleBugs },
  { key: 'allowance', fine: 'The weekly allowance running out before its reset.', detect: allowance },
  {
    key: 'unreachable_tool',
    fine: 'A tool the fleet calls being refused more than half the time, or a goal missing a resource.',
    detect: unreachableTool,
  },
  { key: 'review_kind', fine: 'One kind of review comment rising three weeks running.', detect: reviewKind },
  {
    key: 'shipped_not_holding',
    fine: 'Goals merged in the last fortnight being sent back or reopened.',
    detect: shippedNotHolding,
  },
  { key: 'gap_repeats', fine: 'Questions reaching you for want of the same thing.', detect: gapRepeats },
  {
    key: 'flaky_check',
    fine: 'A check going red then green with no new commit on two pull requests.',
    detect: flakyCheck,
  },
  { key: 'other_overused', fine: 'The `other` label standing for a reason the lists lack.', detect: otherOverused },
  { key: 'advice_declined', fine: 'One kind of advice turned down two times in three.', detect: adviceDeclined },
  { key: 'shipped_unchecked', fine: 'Shipped goals with no reading since their merge.', detect: shippedUnchecked },
  { key: 'triage_missed', fine: 'Bugs found in review where the answers did not point.', detect: triageMissed },
];

/** Every scripted check, counted afresh: what tripped, merged and ranked, and what was counted and did not. */
export function countFindings(input: FindingsInput): { findings: Finding[]; fine: Omit<FineCheck, 'question'>[] } {
  const drafts: Draft[] = [];
  const fine: Omit<FineCheck, 'question'>[] = [];
  for (const check of CHECKS) {
    const { counted, found } = check.detect(input);
    drafts.push(...found);
    if (counted && found.length === 0) fine.push({ key: check.key, line: check.fine });
  }
  return {
    findings: rankFindings(mergeFindings(drafts)).map((f) => ({ ...f, acted: input.acted(f.subject) })),
    fine,
  };
}

/** One finding per subject, keeping every line; the larger cost stands, and the actions are pooled to three. */
export function mergeFindings(drafts: readonly Draft[]): Draft[] {
  const out = new Map<string, Draft>();
  for (const d of drafts) {
    const seen = out.get(d.subject);
    if (seen === undefined) {
      out.set(d.subject, { ...d, lines: [...d.lines], actions: d.actions.slice(0, MAX_ACTIONS) });
      continue;
    }
    seen.lines.push(...d.lines);
    seen.goal ??= d.goal;
    if (costOrder(d.cost, seen.cost) < 0) seen.cost = d.cost;
    for (const a of d.actions)
      if (seen.actions.length < MAX_ACTIONS && !seen.actions.some((s) => s.id === a.id)) seen.actions.push(a);
  }
  return [...out.values()].filter((d) => d.actions.length > 0);
}

/** By agent time, then money, then subject so a tie reads the same twice. */
export function rankFindings<T extends Pick<Finding, 'subject' | 'cost'>>(findings: readonly T[]): T[] {
  return [...findings].sort((a, b) => costOrder(a.cost, b.cost) || a.subject.localeCompare(b.subject));
}

function costOrder(a: FindingCost, b: FindingCost): number {
  return b.agentMs - a.agentMs || (b.costUsd ?? 0) - (a.costUsd ?? 0);
}

export function duration(ms: number): string {
  if (ms < HOUR) return `${Math.max(0, Math.round(ms / MINUTE))}m`;
  if (ms >= 10 * HOUR) return `${Math.round(ms / HOUR)}h`;
  const hours = Math.floor(ms / HOUR);
  const minutes = Math.round((ms - hours * HOUR) / MINUTE);
  if (minutes === 60) return `${hours + 1}h`;
  return minutes === 0 ? `${hours}h` : `${hours}h ${String(minutes).padStart(2, '0')}m`;
}

function ago(ms: number): string {
  const days = Math.round(ms / DAY);
  return ms < 2 * DAY ? duration(ms) : `${days} days`;
}

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

function pct(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}

function goalCost(input: FindingsInput, goal: number, from: number, to: number): number {
  let usd = 0;
  for (const e of input.events)
    if (input.goalOfAgent.get(e.agentId) === goal && within(Date.parse(e.at), from, to))
      usd = roundUsd(usd + e.costUsd);
  return usd;
}

function goalTime(input: FindingsInput, from: number, to: number): Map<number, number> {
  const out = new Map<number, number>();
  for (const s of input.stretches) {
    if (s.goal === null) continue;
    const ms = clippedMs(s, from, to);
    if (ms > 0) out.set(s.goal, (out.get(s.goal) ?? 0) + ms);
  }
  return out;
}

/** The part of `[from, to]` an ask stood open, less the time its goal was snoozed. */
function parkedWithin(ask: AskRecord, from: number, to: number): number {
  const span = { from: Date.parse(ask.openedAt), to: ask.settledAt === null ? to : Date.parse(ask.settledAt) };
  return clippedMs(span, from, to) - snoozedWithin(ask.snoozed ?? [], Math.max(from, span.from), Math.min(to, span.to));
}

/** Asks wait on you longer than they used to: the median wait up by a quarter and an hour. */
export function askWait(input: FindingsInput): Detected {
  const { now, before } = input.askWait;
  if (now === null || before === null) return { counted: false, found: [] };
  if (now <= before * (1 + ASK_WAIT_UP_BY) || now - before <= ASK_WAIT_UP_MS) return { counted: true, found: [] };
  const { from, to } = input.window;
  let parkedMs = 0;
  const parked = new Set<string>();
  for (const ask of input.asks) {
    if (ask.agentId === null) continue;
    const ms = parkedWithin(ask, from, to);
    if (ms <= 0) continue;
    parkedMs += ms;
    parked.add(ask.agentId);
  }
  const open = input.asks.filter((a) => a.open && Date.parse(a.openedAt) <= to).length;
  const times = now / before;
  return {
    counted: true,
    found: [
      {
        subject: 'asks',
        goal: null,
        lines: [
          line(
            'ask_wait',
            times >= 1.75
              ? `Asks wait on you ${times.toFixed(1)} times as long as the week before.`
              : `Asks wait on you ${pct(times - 1)} longer than the week before.`,
            `Median ${duration(now)}, was ${duration(before)}.` +
              (parked.size === 0
                ? ''
                : ` ${parked.size} ${parked.size === 1 ? 'worker' : 'workers'} sat parked ${duration(parkedMs)} in all.`),
          ),
        ],
        cost: { agentMs: parkedMs, costUsd: null, kind: 'parked', note: `${open} ${open === 1 ? 'ask' : 'asks'} open` },
        actions: [action('needs_you', open === 0 ? 'Open Needs you' : `Answer ${open} ${open === 1 ? 'ask' : 'asks'}`)],
      },
    ],
  };
}

/** A goal whose agent time is over twice that of a goal ranked above it. */
export function goalOverRank(input: FindingsInput): Detected {
  const { from, to } = input.window;
  const times = goalTime(input, from, to);
  const total = [...input.stretches].reduce((n, s) => n + clippedMs(s, from, to), 0);
  const ranked = [...times]
    .map(([goal, ms]) => ({ goal, ms, rank: input.facts.rank(goal) }))
    .filter((g): g is { goal: number; ms: number; rank: number } => g.rank !== null)
    .sort((a, b) => a.rank - b.rank);
  if (ranked.length < 2 || total === 0) return { counted: false, found: [] };
  const found: Draft[] = [];
  for (const g of ranked) {
    if (g.ms < OVER_RANK_MIN_MS || input.facts.flagged(g.goal)) continue;
    const above = ranked.find((h) => h.rank < g.rank && g.ms > OVER_RANK_FACTOR * h.ms);
    if (above === undefined) continue;
    const actions: FindingAction[] = [];
    if (!input.facts.flagged(above.goal)) actions.push(action('put_first', 'Put first', { goal: above.goal }));
    actions.push(action('pause', 'Pause', { goal: g.goal }));
    actions.push(action('split', 'Split it', { goal: g.goal }));
    found.push({
      subject: `goal:${g.goal}`,
      goal: g.goal,
      lines: [
        line(
          'goal_over_rank',
          `Holds ${pct(g.ms / total)} of agent time; it is ranked ${ordinal(g.rank)}.`,
          `A goal ranked ${ordinal(above.rank)} held ${pct(above.ms / total)}.`,
          [above.goal],
        ),
      ],
      cost: { agentMs: g.ms - above.ms, costUsd: goalCost(input, g.goal, from, to), kind: 'agent', note: null },
      actions,
    });
  }
  return { counted: true, found };
}

export function bugTime(input: FindingsInput, from: number, to: number): Map<number, number> {
  const out = new Map<number, number>();
  for (const s of input.stretches) {
    if (s.goal === null || input.facts.kind(s.goal) !== 'bug') continue;
    const ms = clippedMs(s, from, Math.min(to, input.firstSendBack.get(s.goal) ?? to));
    if (ms > 0) out.set(s.goal, (out.get(s.goal) ?? 0) + ms);
  }
  return out;
}

/** A module's bug-fix time up by half on the week before, and over two hours. */
export function moduleBugs(input: FindingsInput): Detected {
  const moduleOf = input.facts.module;
  if (moduleOf === null) return { counted: false, found: [] };
  const byModule = (times: Map<number, number>): Map<string, { ms: number; goals: number[] }> => {
    const out = new Map<string, { ms: number; goals: number[] }>();
    for (const [goal, ms] of times) {
      const module = moduleOf(goal);
      if (module === null) continue;
      const m = out.get(module) ?? { ms: 0, goals: [] };
      m.ms += ms;
      m.goals.push(goal);
      out.set(module, m);
    }
    return out;
  };
  const now = byModule(bugTime(input, input.window.from, input.window.to));
  const prior = byModule(bugTime(input, input.before.from, input.before.to));
  const found: Draft[] = [];
  for (const [module, m] of now) {
    const was = prior.get(module)?.ms ?? 0;
    if (m.ms <= MODULE_BUGS_MIN_MS || m.ms <= was * (1 + MODULE_BUGS_UP_BY)) continue;
    const goals = m.goals.sort((a, b) => a - b);
    const sentence = `Bug fixes in ${module} rose from ${duration(was)} to ${duration(m.ms)}.`;
    found.push({
      subject: `module:${module}`,
      goal: null,
      lines: [
        line('module_bugs', sentence, `${goals.length} bug ${goals.length === 1 ? 'goal' : 'goals'} this week.`, goals),
      ],
      cost: {
        agentMs: m.ms,
        costUsd: roundUsd(goals.reduce((n, g) => n + goalCost(input, g, input.window.from, input.window.to), 0)),
        kind: 'agent',
        note: null,
      },
      actions: [
        action('open_goal', `Open a goal to clean up ${module}`, {
          ticket: {
            title: `Clean up the code behind ${module}'s bug fixes`,
            body: [
              sentence,
              '',
              `Fixing them one at a time is not holding. Bug goals this week: ${goals.map((g) => `#${g}`).join(', ')}.`,
              '',
              'Filed from Insights by LubbDubb.',
            ].join('\n'),
          },
        }),
        ...(input.facts.moduleSupervised(module) ? [action('module_doc', `Add it to ${module}'s document`)] : []),
      ],
    });
  }
  return { counted: true, found };
}

/** The allowance runs out before the reset; what it costs is the slots idle until then. */
export function allowance(input: FindingsInput): Detected {
  const a = input.allowance;
  if (a === null || a.beforeReset === null) return { counted: false, found: [] };
  if (!a.beforeReset || a.exhaustsAt === null || a.resetsAt === null) return { counted: true, found: [] };
  const idleMs = Math.max(0, Date.parse(a.resetsAt) - Date.parse(a.exhaustsAt));
  const { from, to } = input.window;
  const fleetMs = input.stretches.reduce((n, s) => n + clippedMs(s, from, to), 0);
  const atRisk = Math.round(idleMs * (fleetMs / (to - from)));
  const actions: FindingAction[] = [];
  const lowest = [...goalTime(input, from, to).keys()]
    .map((goal) => ({ goal, rank: input.facts.rank(goal) }))
    .filter((g): g is { goal: number; rank: number } => g.rank !== null && !input.facts.flagged(g.goal))
    .sort((x, y) => y.rank - x.rank)[0];
  if (lowest !== undefined && lowest.rank > 1)
    actions.push(action('pause', `Hold the lowest rank (${ordinal(lowest.rank)})`, { goal: lowest.goal }));
  actions.push(action('setup', 'Choose a cheaper model', { configTab: 'values' }));
  return {
    counted: true,
    found: [
      {
        subject: 'allowance',
        goal: null,
        lines: [
          line(
            'allowance',
            `The weekly allowance runs out ${duration(idleMs)} before its reset.`,
            'At this pace the fleet stands idle until it resets.',
          ),
        ],
        cost: { agentMs: atRisk, costUsd: null, kind: 'at_risk', note: 'idle fleet' },
        actions,
      },
    ],
  };
}

/** A tool, per channel, refused on more than half its calls in the window. */
export function unreachableTool(input: FindingsInput): Detected {
  if (input.mcpCalls.length === 0 && input.missingResources.length === 0) return { counted: false, found: [] };
  const tally = new Map<
    string,
    { channel: string; tool: string; calls: number; refused: number; error: string | null }
  >();
  for (const call of input.mcpCalls) {
    const key = `${call.channel}:${call.tool}`;
    const t = tally.get(key) ?? { channel: call.channel, tool: call.tool, calls: 0, refused: 0, error: null };
    t.calls += 1;
    if (!call.ok) {
      t.refused += 1;
      t.error = call.error ?? t.error;
    }
    tally.set(key, t);
  }
  const found = [...tally]
    .filter(([, t]) => t.refused * 2 > t.calls)
    .map(([key, t]): Draft => ({
      subject: `tool:${key}`,
      goal: null,
      lines: [
        line(
          'unreachable_tool',
          `The ${t.channel} channel's ${t.tool} was refused on ${t.refused} of ${t.calls} calls.`,
          t.error === null ? null : `Last refusal: ${t.error}`,
        ),
      ],
      cost: {
        agentMs: 0,
        costUsd: null,
        kind: 'agent',
        note: `${t.refused} refused ${t.refused === 1 ? 'call' : 'calls'}`,
      },
      actions: [action('setup', 'Fix in setup', { configTab: 'mcp' })],
    }));
  return { counted: true, found: [...found, ...missingResources(input)] };
}

/** A goal's resources, asked for once it was delivered, that nobody has provided yet: one finding per goal. */
function missingResources(input: FindingsInput): Draft[] {
  const byGoal = new Map<string, MissingResource[]>();
  for (const r of input.missingResources) byGoal.set(r.originRef, [...(byGoal.get(r.originRef) ?? []), r]);
  return [...byGoal].map(([originRef, missing]): Draft => {
    const goal = missing[0]!.goal;
    const names = missing.map((r) => `**${r.name}**`).join(', ');
    const asked = missing.reduce((a, r) => (r.askedAt < a ? r.askedAt : a), missing[0]!.askedAt);
    const n = missing.length;
    return {
      subject: `resource:${originRef}`,
      goal,
      lines: [
        line(
          'unreachable_tool',
          `${goal === null ? originRef : `#${goal}`} is missing ${n === 1 ? 'a resource' : `${n} resources`} its checks need: ${names}.`,
          `Asked for ${ago(input.now - Date.parse(asked))} ago; the checks that use ${n === 1 ? 'it' : 'them'} cannot run.`,
          goal === null ? [] : [goal],
        ),
      ],
      cost: { agentMs: 0, costUsd: null, kind: 'agent', note: `${n} missing ${n === 1 ? 'resource' : 'resources'}` },
      actions: [
        action('needs_you', 'Provide it (Needs you)'),
        ...(goal === null ? [] : [action('proof', 'Open its Validate pane', { goal })]),
      ],
    };
  });
}

/** A review-comment kind whose agent time rose three weeks running and is over an hour a week. */
export function reviewKind(input: FindingsInput): Detected {
  const tail = input.reviewStacks.slice(-(REVIEW_RISING_WEEKS + 1));
  const any = tail.some((p) => Object.values(p.parts).some((ms) => ms > 0));
  if (tail.length < REVIEW_RISING_WEEKS + 1 || !any) return { counted: false, found: [] };
  const kinds = new Set(tail.flatMap((p) => Object.keys(p.parts)));
  kinds.delete(UNLABELLED);
  const found: Draft[] = [];
  for (const kind of [...kinds].sort()) {
    const series = tail.map((p) => p.parts[kind] ?? 0);
    const last = series.at(-1) ?? 0;
    if (last <= REVIEW_MIN_MS || !series.every((v, i) => i === 0 || v > series[i - 1]!)) continue;
    const labelled = !kind.startsWith('area: ');
    const [what = kind, author = 'person'] = kind.replace(/^area: /, '').split(' · ');
    const from = author === 'bot' ? 'a bot' : 'people';
    const about = labelled ? `asking for ${what} from ${from}` : `on ${what} from ${from}`;
    found.push({
      subject: `review:${kind}`,
      goal: null,
      lines: [
        line(
          'review_kind',
          `Answering review comments ${about} rose ${REVIEW_RISING_WEEKS} weeks running, to ${duration(last)}.`,
          series.map((v) => duration(v)).join(' → '),
        ),
      ],
      cost: { agentMs: last, costUsd: null, kind: 'agent', note: null },
      actions: [
        action('open_goal', 'Open a goal for a lint rule', {
          ticket: {
            title: labelled
              ? `A lint rule for review comments asking for ${what}`
              : `A lint rule for the review comments on ${what}`,
            body: [
              `Answering review comments ${about} took ${series.map((v) => duration(v)).join(', ')} of agent time over the last ${series.length} weeks, rising each week.`,
              '',
              'Find what those comments keep asking for and make a lint rule or check catch it before review.',
              '',
              'Filed from Insights by LubbDubb.',
            ].join('\n'),
          },
        }),
      ],
    });
  }
  return { counted: true, found };
}

/** A goal merged in the last fortnight that was sent back or reopened after it. */
export function shippedNotHolding(input: FindingsInput): Detected {
  const { now } = input;
  const merged = input.merges.filter((m) => m.goal !== null && within(m.at, now - HOLDING_MS, now));
  if (merged.length === 0) return { counted: false, found: [] };
  const found: Draft[] = [];
  for (const goal of [...new Set(merged.map((m) => m.goal!))].sort((a, b) => a - b)) {
    const mergedAt = Math.min(...merged.filter((m) => m.goal === goal).map((m) => m.at));
    const after = input.sendBacks.filter((s) => s.goal === goal && Date.parse(s.at) > mergedAt);
    const first = after[0];
    if (first === undefined) continue;
    const since = Math.max(Date.parse(first.at), input.window.from);
    let agentMs = 0;
    for (const s of input.stretches) if (s.goal === goal) agentMs += clippedMs(s, since, input.window.to);
    const kinds = [...new Set(after.map((s) => (s.kind === 'reopened' ? 'reopened' : 'sent back')))];
    found.push({
      subject: `goal:${goal}`,
      goal,
      lines: [
        line(
          'shipped_not_holding',
          `Merged ${ago(now - mergedAt)} ago and ${kinds.join(' and ')} since.`,
          first.detail,
        ),
      ],
      cost: { agentMs, costUsd: goalCost(input, goal, since, input.window.to), kind: 'agent', note: null },
      actions: [action('proof', 'Tighten its proof plan', { goal })],
    });
  }
  return { counted: true, found };
}
