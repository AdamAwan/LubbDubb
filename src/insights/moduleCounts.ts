import { NOTHING_MISSING } from './labels.js';
import type { EffortKind, LabelUse } from '../types.js';
import { clippedMs, within, type Stretch } from './agentTime.js';
import { duration } from './findings.js';
import { action, line, type Draft } from './findingParts.js';
import type { GoalFacts } from './insightsEffort.js';

// → docs/spec/25-insights.md#who-counts-and-who-judges

const TITLE_MAX = 80;

interface Span {
  from: number;
  to: number;
}

export interface ModuleCountsInput {
  window: Span;
  before: Span;
  stretches: readonly Stretch[];
  firstSendBack: ReadonlyMap<number, number>;
  facts: GoalFacts;
  /** Label uses since the week before's start. */
  labelUses: readonly LabelUse[];
}

interface GoalKindTime {
  goal: number;
  title: string | null;
  kind: EffortKind;
  now: number;
  before: number;
}

interface LabelCount {
  label: string;
  now: number;
  before: number;
}

export interface ModuleCounts {
  module: string;
  agentMs: { now: number; before: number };
  goals: GoalKindTime[];
  sendBacks: LabelCount[];
  gaps: LabelCount[];
}

/** A module's own counts, this week against the week before: agent time by goal and kind, send-backs and gaps by label. */
export function countModule(input: ModuleCountsInput, module: string): ModuleCounts {
  const moduleOf = input.facts.module;
  const inModule = (goal: number | null): goal is number =>
    goal !== null && moduleOf !== null && moduleOf(goal) === module;
  const times = new Map<string, GoalKindTime>();
  const add = (goal: number, kind: EffortKind, side: 'now' | 'before', ms: number): void => {
    if (ms <= 0) return;
    const key = `${goal}:${kind}`;
    const row = times.get(key) ?? { goal, title: input.facts.title(goal), kind, now: 0, before: 0 };
    row[side] += ms;
    times.set(key, row);
  };
  for (const s of input.stretches) {
    if (!inModule(s.goal)) continue;
    const plain: EffortKind = input.facts.kind(s.goal);
    const turned = input.firstSendBack.get(s.goal) ?? Infinity;
    for (const [side, span] of [
      ['now', input.window],
      ['before', input.before],
    ] as const) {
      add(s.goal, plain, side, clippedMs(s, span.from, Math.min(span.to, turned)));
      add(s.goal, 'rework', side, clippedMs(s, Math.max(span.from, turned), span.to));
    }
  }
  const goals = [...times.values()].sort((a, b) => b.now - a.now || b.before - a.before || a.goal - b.goal);
  const agentMs = goals.reduce((n, g) => ({ now: n.now + g.now, before: n.before + g.before }), { now: 0, before: 0 });
  const labels = (question: LabelUse['question']): LabelCount[] => {
    const out = new Map<string, LabelCount>();
    for (const u of input.labelUses) {
      if (u.question !== question || u.label === NOTHING_MISSING || !inModule(u.goal)) continue;
      const at = Date.parse(u.at);
      const side = within(at, input.window.from, input.window.to)
        ? 'now'
        : within(at, input.before.from, input.before.to)
          ? 'before'
          : null;
      if (side === null) continue;
      const row = out.get(u.label) ?? { label: u.label, now: 0, before: 0 };
      row[side] += 1;
      out.set(u.label, row);
    }
    return [...out.values()].sort((a, b) => b.now - a.now || a.label.localeCompare(b.label));
  };
  return { module, agentMs, goals, sendBacks: labels('send_back'), gaps: labels('gap') };
}

/** The counts as the weekly look's wake carries them. */
export function moduleCountLines(c: ModuleCounts): string[] {
  const goalLines =
    c.goals.length === 0
      ? ['- No agent time on its goals either week.']
      : c.goals.map(
          (g) =>
            `- #${g.goal}${g.title === null ? '' : ` ${g.title}`} (${g.kind}): ${duration(g.now)} this week, ` +
            `${duration(g.before)} the week before`,
        );
  const labelLines = (rows: readonly LabelCount[], none: string): string[] =>
    rows.length === 0 ? [none] : rows.map((r) => `- ${r.label}: ${r.now} this week, ${r.before} the week before`);
  return [
    `## Your module’s counts`,
    '',
    `Counted by LubbDubb. Agent time on ${c.module}’s goals: ${duration(c.agentMs.now)} this week, ` +
      `${duration(c.agentMs.before)} the week before.`,
    '',
    '### Agent time by goal and kind',
    '',
    ...goalLines,
    '',
    '### Send-backs by label',
    '',
    ...labelLines(c.sendBacks, '- None either week.'),
    '',
    '### Gaps by label',
    '',
    ...labelLines(c.gaps, '- None either week.'),
    '',
    `Where these show something no count tripped, file it with finding_write on the subject \`module:${c.module}\`: ` +
      'it is drawn on Insights under your name, with these numbers and a goal to open.',
    '',
  ];
}

/** What a module supervisor files on its own module with no count tripped: LubbDubb's numbers, and a goal to open. */
export function moduleLook(c: ModuleCounts, why: string): Draft {
  const title = `${c.module}: ${why.split(/(?<=[.!?])\s/)[0] ?? why}`.slice(0, TITLE_MAX).trim();
  const sendBacks = c.sendBacks.reduce((n, r) => n + r.now, 0);
  const gaps = c.gaps.reduce((n, r) => n + r.now, 0);
  const sentence =
    `${c.module} held ${duration(c.agentMs.now)} of agent time this week, ${duration(c.agentMs.before)} the week ` +
    'before.';
  const goals = [...new Set(c.goals.filter((g) => g.now > 0).map((g) => g.goal))].sort((a, b) => a - b);
  return {
    subject: `module:${c.module}`,
    goal: null,
    lines: [
      line(
        'module_look',
        sentence,
        `${sendBacks} ${sendBacks === 1 ? 'send-back' : 'send-backs'} and ${gaps} ${gaps === 1 ? 'gap' : 'gaps'} this week.`,
        goals,
      ),
    ],
    cost: { agentMs: c.agentMs.now, costUsd: null, kind: 'agent', note: null },
    actions: [
      action('open_goal', `Open a goal in ${c.module}`, {
        ticket: {
          title,
          body: [why, '', sentence, '', `Filed from Insights by the module supervisor of ${c.module}.`].join('\n'),
        },
      }),
    ],
  };
}
