import type { AdviceSplit, FindingFiling, SupervisorLevel } from '../types.js';
import { within } from './agentTime.js';
import { action, line, type Draft } from './findingParts.js';
import { roundUsd } from './issueSpend.js';
import type { WakeFact } from './supervisorSpend.js';

// → docs/spec/25-insights.md#the-fleet-look

const LEVELS: readonly SupervisorLevel[] = ['goal', 'feature', 'module', 'fleet'];
const TITLE_MAX = 80;

/** What a fleet suggestion would change. */
export type FleetTarget = 'setting' | 'skill' | 'harness';

export const FLEET_TARGETS: readonly FleetTarget[] = ['setting', 'skill', 'harness'];

/** The parts of LubbDubb a harness suggestion may name, each with the spec that owns it. Fixed, so naming one can carry nothing of the project. */
export const HARNESS_AREAS = {
  'supervisor-wakes': { label: 'supervisor wakes and their budget', spec: 'docs/spec/02-supervisor.md' },
  moves: { label: 'the moves a supervisor picks from', spec: 'docs/spec/03-moves.md' },
  'post-merge': { label: 'proof plans and watching a release', spec: 'docs/spec/04-post-merge.md' },
  'reaching-the-operator': { label: 'cards and conversations', spec: 'docs/spec/05-reaching-the-operator.md' },
  feed: { label: 'the feed and transcripts', spec: 'docs/spec/06-feed.md' },
  'project-knowledge': { label: 'project skills', spec: 'docs/spec/07-project-knowledge.md' },
  runtime: { label: 'how a supervisor turn is launched', spec: 'docs/spec/08-runtime.md' },
  configuration: { label: 'configuration and defaults', spec: 'docs/spec/09-configuration.md' },
  'needs-you': { label: 'the Needs you page', spec: 'docs/spec/11-needs-you.md' },
  priorities: { label: 'ordering the work', spec: 'docs/spec/14-priorities.md' },
  shelving: { label: 'shelving a waiting worker', spec: 'docs/spec/15-shelving.md' },
  inbox: { label: 'the inbox', spec: 'docs/spec/16-inbox.md' },
  standup: { label: 'the standup', spec: 'docs/spec/17-standup.md' },
  'fleet-supervisor': { label: 'the fleet supervisor', spec: 'docs/spec/19-fleet-supervisor.md' },
  signals: { label: 'signals', spec: 'docs/spec/20-signals.md' },
  'feature-supervisor': { label: 'feature supervisors', spec: 'docs/spec/22-feature-supervisor.md' },
  'module-supervisor': { label: 'module supervisors', spec: 'docs/spec/24-module-supervisor.md' },
  insights: { label: 'Insights', spec: 'docs/spec/25-insights.md' },
  'source-reads': { label: 'reading the sources', spec: 'docs/spec/26-source-reads.md' },
} as const;

export type HarnessArea = keyof typeof HARNESS_AREAS;

export function isHarnessArea(area: string): area is HarnessArea {
  return Object.hasOwn(HARNESS_AREAS, area);
}

interface FleetLevelCounts {
  level: SupervisorLevel;
  wakes: number;
  acted: number;
  failed: number;
  costUsd: number;
  costBeforeUsd: number;
  idleCostUsd: number;
  /** Of the input tokens read, the share read from the prompt cache; null where no wake said. */
  cacheShare: number | null;
  /** Input tokens read per wake, on the wakes that said. */
  inputPerWake: number | null;
}

export interface FleetCounts {
  levels: FleetLevelCounts[];
  /** Times a budget held a wake in the window, and in the week before. */
  holds: { now: number; before: number };
  advice: AdviceSplit['byKind'];
}

interface Span {
  from: number;
  to: number;
}

/** The fleet's supervisors over the window against the week before, as the look reads them and a suggestion is drawn with. */
export function countFleet(
  wakes: readonly WakeFact[],
  holds: readonly number[],
  advice: AdviceSplit['byKind'],
  window: Span,
  before: Span,
): FleetCounts {
  const levels = LEVELS.flatMap((level): FleetLevelCounts[] => {
    const mine = wakes.filter((w) => w.level === level);
    const now = mine.filter((w) => within(w.at, window.from, window.to));
    const then = mine.filter((w) => within(w.at, before.from, before.to));
    if (now.length === 0 && then.length === 0) return [];
    const cost = (ws: readonly WakeFact[]): number => roundUsd(ws.reduce((n, w) => n + (w.costUsd ?? 0), 0));
    const told = now.filter((w) => w.inputTokens != null && w.inputTokens > 0);
    const input = told.reduce((n, w) => n + (w.inputTokens ?? 0), 0);
    const cached = told.reduce((n, w) => n + (w.cacheReadTokens ?? 0), 0);
    return [
      {
        level,
        wakes: now.length,
        acted: now.filter((w) => w.acted).length,
        failed: now.filter((w) => w.failed).length,
        costUsd: cost(now),
        costBeforeUsd: cost(then),
        idleCostUsd: cost(now.filter((w) => !w.acted)),
        cacheShare: input === 0 ? null : cached / input,
        inputPerWake: told.length === 0 ? null : Math.round(input / told.length),
      },
    ];
  });
  return {
    levels,
    holds: {
      now: holds.filter((at) => within(at, window.from, window.to)).length,
      before: holds.filter((at) => within(at, before.from, before.to)).length,
    },
    advice,
  };
}

function usd(n: number): string {
  return `$${n.toFixed(2)}`;
}

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

/** One line per level, numbers and fixed words only, so it is safe wherever it is sent. */
export function levelLines(counts: FleetCounts): string[] {
  return counts.levels.map((l) => {
    const parts = [
      `${l.wakes} ${l.wakes === 1 ? 'wake' : 'wakes'}, ${l.acted} acted, ${l.failed} failed`,
      `${usd(l.costUsd)} (${usd(l.costBeforeUsd)} the week before), ${usd(l.idleCostUsd)} on wakes that did nothing`,
    ];
    if (l.cacheShare !== null) parts.push(`${percent(l.cacheShare)} of input read from the cache`);
    if (l.inputPerWake !== null) parts.push(`${l.inputPerWake} input tokens a wake`);
    return `- ${l.level}: ${parts.join('; ')}`;
  });
}

/** The look's counts, as its wake carries them. */
export function fleetLookLines(counts: FleetCounts, skills: readonly string[]): string[] {
  const advice = counts.advice.map(
    (a) => `- ${a.kind}: ${a.accepted} accepted, ${a.declined} declined, ${a.stale} left a week unanswered`,
  );
  return [
    '## The daily look',
    '',
    'Counted by LubbDubb over the last seven days, against the seven before. Read them for what would make the ' +
      'fleet run better or cost less, and file up to three suggestions with fleet_suggest. File nothing if nothing ' +
      'is worth changing: a quiet look is a good look.',
    '',
    '### Supervisor wakes by level',
    '',
    ...(counts.levels.length === 0 ? ['- No supervisor woke either week.'] : levelLines(counts)),
    '',
    `Budget held a wake ${counts.holds.now} times this week, ${counts.holds.before} the week before.`,
    '',
    '### Advice and what became of it',
    '',
    ...(advice.length === 0 ? ['- No suggestion was settled either week.'] : advice),
    '',
    '### What a suggestion may name',
    '',
    '- `setting`: a configuration key, as `supervisor.featureWakesPerHour`.',
    `- \`skill\`: one of this project's skills: ${skills.length === 0 ? '(none found)' : skills.join(', ')}.`,
    `- \`harness\`: a part of LubbDubb itself: ${Object.keys(HARNESS_AREAS).join(', ')}.`,
    '',
    'A harness suggestion may be sent to LubbDubb’s authors. Write its why about LubbDubb alone: never a goal, ' +
      'a customer, a person, a repository or anything else of this project. Anything that names one is left out ' +
      'before it is sent.',
    '',
  ];
}

export function fleetSubject(target: FleetTarget, area: string): string {
  return `fleet:${target}:${area}`;
}

export function parseFleetSubject(subject: string): { target: FleetTarget; area: string } | null {
  const m = /^fleet:(setting|skill|harness):(.+)$/.exec(subject);
  return m === null ? null : { target: m[1] as FleetTarget, area: m[2]! };
}

function firstSentence(why: string): string {
  return why.split(/(?<=[.!?])\s/)[0] ?? why;
}

/** A fleet suggestion as a finding: LubbDubb's numbers for the line, and the one action its target offers. */
export function fleetLook(filing: Pick<FindingFiling, 'subject' | 'why'>, counts: FleetCounts): Draft | null {
  const parsed = parseFleetSubject(filing.subject);
  if (parsed === null) return null;
  const { target, area } = parsed;
  if (target === 'harness' && !isHarnessArea(area)) return null;
  const cost = counts.levels.reduce((n, l) => n + l.costUsd, 0);
  const before = counts.levels.reduce((n, l) => n + l.costBeforeUsd, 0);
  const idle = roundUsd(counts.levels.reduce((n, l) => n + l.idleCostUsd, 0));
  const sentence =
    `Supervisors cost ${usd(roundUsd(cost))} this week (${usd(roundUsd(before))} the week before), ` +
    `${usd(idle)} of it on wakes that did nothing.`;
  const named = target === 'harness' ? HARNESS_AREAS[area as HarnessArea].label : area;
  const title = `${named}: ${firstSentence(filing.why)}`.slice(0, TITLE_MAX).trim();
  const act =
    target === 'setting'
      ? action('setup', `Change ${area} in setup`, { configTab: 'values' })
      : target === 'skill'
        ? action('open_goal', `Open a goal to change ${area}`, {
            ticket: {
              title,
              body: [
                filing.why,
                '',
                sentence,
                '',
                `Filed from Insights by the fleet supervisor's daily look, on the skill ${area}.`,
              ].join('\n'),
            },
          })
        : action('upstream', 'Raise on LubbDubb');
  return {
    subject: filing.subject,
    goal: null,
    lines: [line('fleet_look', sentence, `A suggestion for ${named}.`)],
    cost: { agentMs: 0, costUsd: idle, kind: 'agent', note: `${usd(idle)} idle` },
    actions: [act],
  };
}
