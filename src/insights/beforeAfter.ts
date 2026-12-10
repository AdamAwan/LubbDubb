import type { BeforeAfterCheck, BeforeAfterLine, FindingCheck, FindingLine } from '../types.js';
import { clippedMs, within } from './agentTime.js';
import { bugTime, countFindings, duration, type FindingsInput } from './findings.js';
import { line } from './findingParts.js';
import { checkFlips } from './flakyChecks.js';
import { adviceMissed } from './advice.js';
import { uncheckedCount } from './shippedChecked.js';
import { outsideIn } from './triageAim.js';
import type { WakeFact } from './supervisorSpend.js';

// → docs/spec/25-insights.md#after-you-act

const DAY = 24 * 3_600_000;
export const CHECK_MS = 14 * DAY;
const HELD_SHOWN_MS = 7 * DAY;

/** What a check is counted over: the detectors' input, and the supervisor wakes a fleet suggestion's check counts. */
export type CountInput = FindingsInput & { wakes?: readonly WakeFact[] };

/** What a check's count is in: agent time, or a number of things. */
const UNITS: Record<FindingCheck, { ms: true } | { one: string; many: string }> = {
  ask_wait: { ms: true },
  goal_over_rank: { ms: true },
  module_bugs: { ms: true },
  module_look: { ms: true },
  allowance: { ms: true },
  review_kind: { ms: true },
  unreachable_tool: { one: 'refused call', many: 'refused calls' },
  shipped_not_holding: { one: 'send-back', many: 'send-backs' },
  gap_repeats: { one: 'question', many: 'questions' },
  other_overused: { one: '`other` label', many: '`other` labels' },
  flaky_check: { one: 'flip', many: 'flips' },
  advice_declined: { one: 'suggestion turned down', many: 'suggestions turned down' },
  shipped_unchecked: { one: 'unchecked goal', many: 'unchecked goals' },
  triage_missed: { one: 'missed thread', many: 'missed threads' },
  fleet_look: { one: 'idle supervisor wake', many: 'idle supervisor wakes' },
};

export interface CheckCount {
  /** The check's count over the input's window. */
  value: number;
  /** Goals with agent time in the window. */
  goals: number;
  /** Whether the check still trips on its subject over the window. */
  trips: boolean;
}

/** A check's count over `input.window`, by the same detectors that found it. */
export function countCheck(
  input: CountInput,
  check: Pick<BeforeAfterCheck, 'subject' | 'checks' | 'check'>,
): CheckCount {
  const { from, to } = input.window;
  const goals = new Set<number>();
  for (const s of input.stretches) if (s.goal !== null && clippedMs(s, from, to) > 0) goals.add(s.goal);
  const trips = countFindings({ ...input, acted: () => null }).findings.some(
    (f) => f.subject === check.subject && f.lines.some((l) => check.checks.includes(l.check)),
  );
  return { value: measure(input, check.check, check.subject), goals: goals.size, trips };
}

type Window = FindingsInput['window'];

function goalMs(input: FindingsInput, w: Window, keep: (goal: number) => boolean): number {
  return input.stretches.reduce((n, s) => n + (s.goal !== null && keep(s.goal) ? clippedMs(s, w.from, w.to) : 0), 0);
}

function inWindow(at: string, w: Window): boolean {
  return within(Date.parse(at), w.from, w.to);
}

function allowanceGap(input: FindingsInput): number {
  const a = input.allowance;
  if (a?.beforeReset !== true || a.exhaustsAt === null || a.resetsAt === null) return 0;
  return Math.max(0, Date.parse(a.resetsAt) - Date.parse(a.exhaustsAt));
}

/** Each check's count over the window, for the part of the subject after its kind. */
const MEASURES: Record<FindingCheck, (input: CountInput, name: string, w: Window, kind: string) => number> = {
  ask_wait: (input) => input.askWait.now ?? 0,
  goal_over_rank: (input, name, w) => goalMs(input, w, (g) => g === Number(name)),
  shipped_not_holding: (input, name, w) =>
    input.sendBacks.filter((s) => s.goal === Number(name) && inWindow(s.at, w)).length,
  module_bugs: (input, name, w) => {
    const moduleOf = input.facts.module;
    if (moduleOf === null) return 0;
    return [...bugTime(input, w.from, w.to)].reduce((n, [g, ms]) => n + (moduleOf(g) === name ? ms : 0), 0);
  },
  module_look: (input, name, w) => {
    const moduleOf = input.facts.module;
    return moduleOf === null ? 0 : goalMs(input, w, (g) => moduleOf(g) === name);
  },
  allowance: allowanceGap,
  review_kind: (input, name) => input.reviewStacks.at(-1)?.parts[name] ?? 0,
  unreachable_tool: (input, name, w, kind) =>
    kind === 'resource'
      ? input.missingResources.filter((r) => r.originRef === name).length
      : input.mcpCalls.filter((c) => !c.ok && `${c.channel}:${c.tool}` === name && inWindow(c.createdAt, w)).length,
  gap_repeats: (input, name, w) =>
    input.labelUses.filter((u) => u.question === 'gap' && u.label === name && inWindow(u.at, w)).length,
  other_overused: (input, name, w) =>
    input.labelUses.filter((u) => u.question === name && u.label === 'other' && inWindow(u.at, w)).length,
  flaky_check: (input, name, w) => checkFlips(input.checkVerdicts, w.from, w.to).filter((f) => f.check === name).length,
  advice_declined: (input, name) => adviceMissed(input, name),
  shipped_unchecked: (input) => uncheckedCount(input),
  triage_missed: (input, name) => outsideIn(input, name),
  fleet_look: (input, _name, w) => (input.wakes ?? []).filter((x) => !x.acted && within(x.at, w.from, w.to)).length,
};

function measure(input: CountInput, check: FindingCheck, subject: string): number {
  const at = subject.indexOf(':');
  return MEASURES[check](input, subject.slice(at + 1), input.window, subject.slice(0, at));
}

const RESOURCE_UNIT = { one: 'missing resource', many: 'missing resources' };

export function formatCount(check: FindingCheck, value: number, subject = ''): string {
  const unit = subject.startsWith('resource:') ? RESOURCE_UNIT : UNITS[check];
  if ('ms' in unit) return duration(value);
  const n = Math.round(value);
  return `${n} ${n === 1 ? unit.one : unit.many}`;
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function lowerFirst(label: string): string {
  return label.charAt(0).toLowerCase() + label.slice(1);
}

/** An open check's line: its count since acting against the week before. */
function openLine(check: BeforeAfterCheck, since: CheckCount): string {
  const goals = `${since.goals} ${since.goals === 1 ? 'goal' : 'goals'} counted since`;
  return (
    `Since ${lowerFirst(check.actionLabel)} on ${day(check.startedAt)}: ` +
    `${formatCount(check.check, since.value, check.subject)} vs ${formatCount(check.check, check.before, check.subject)} the week before, ${goals}.`
  );
}

/** A held check's line: its count over the fortnight against the week before. */
function heldLine(check: BeforeAfterCheck): string {
  return (
    `Held after ${lowerFirst(check.actionLabel)} on ${day(check.startedAt)}: ` +
    `${formatCount(check.check, check.after ?? 0, check.subject)} over the fortnight vs ${formatCount(check.check, check.before, check.subject)} the week before.`
  );
}

/** The line a returned check adds to its finding, drawn again. */
export function returnedLine(check: BeforeAfterCheck): FindingLine {
  return line(
    check.check,
    `Came back after ${lowerFirst(check.actionLabel)} on ${day(check.startedAt)}.`,
    `${formatCount(check.check, check.after ?? 0, check.subject)} over the fortnight since, ` +
      `${formatCount(check.check, check.before, check.subject)} the week before.` +
      (check.note === null ? '' : ` Its filer: ${check.note}`),
  );
}

/** What checked and fine draws: the open checks, and those held for a week past their end. */
export function beforeAfterLines(
  checks: readonly BeforeAfterCheck[],
  now: number,
  since: (check: BeforeAfterCheck) => CheckCount,
  ownerName: (owner: number | null) => string,
): BeforeAfterLine[] {
  return checks.flatMap((c): BeforeAfterLine[] => {
    if (c.status === 'returned') return [];
    if (c.status === 'held' && now >= Date.parse(c.endsAt) + HELD_SHOWN_MS) return [];
    return [
      {
        id: c.id,
        subject: c.subject,
        status: c.status,
        line: c.status === 'open' ? openLine(c, since(c)) : heldLine(c),
        owner: ownerName(c.owner),
        endsAt: c.endsAt,
        note: c.note,
      },
    ];
  });
}
