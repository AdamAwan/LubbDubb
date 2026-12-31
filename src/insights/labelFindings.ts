import type { LabelQuestion, LabelUse } from '../types.js';
import { HARNESS_FAULT, NOTHING_MISSING } from './labels.js';
import { action, line, type Detected, type Draft } from './findingParts.js';
import type { FindingsInput } from './findings.js';

// → docs/spec/insights.md#findings

const GAP_REPEATS = 3;
const OTHER_SHARE = 1 / 3;
const OTHER_MIN_USES = 3;
const LINES_SHOWN = 3;

const QUESTION_WORDS: Record<LabelQuestion, string> = {
  gap: 'gap',
  send_back: 'send-back',
  review_comment: 'review-comment',
  source: 'source',
};

const NOT_ONE_THING: ReadonlySet<string> = new Set(['other', NOTHING_MISSING, HARNESS_FAULT]);
const KEPT_IN_NOTES = new Set(['ticket', 'nowhere']);

/**
 * The same gap label on three times the operator had to step in in the window, most of which should
 * have come from a source the fleet cannot read yet; `other` is never one thing.
 */
export function gapRepeats(input: FindingsInput): Detected {
  const gaps = input.labelUses.filter((u) => u.question === 'gap');
  if (gaps.length === 0) return { counted: false, found: [] };
  const byLabel = new Map<string, LabelUse[]>();
  for (const g of gaps) if (!NOT_ONE_THING.has(g.label)) byLabel.set(g.label, [...(byLabel.get(g.label) ?? []), g]);
  const found: Draft[] = [];
  for (const [label, uses] of [...byLabel].sort(([a], [b]) => a.localeCompare(b))) {
    if (uses.length < GAP_REPEATS) continue;
    const source = topSource(input.labelUses, uses);
    if (source === null || KEPT_IN_NOTES.has(source)) continue;
    const goals = [...new Set(uses.flatMap((u) => (u.goal === null ? [] : [u.goal])))].sort((a, b) => a - b);
    const sentence = `You had to step in ${uses.length} times this week for want of the same thing: ${label}. Most should have come from: ${source}.`;
    found.push({
      subject: `gap:${label}`,
      goal: null,
      lines: [
        line(
          'gap_repeats',
          sentence,
          uses
            .slice(-LINES_SHOWN)
            .map((u) => u.line)
            .join(' · '),
          goals,
        ),
      ],
      cost: { agentMs: 0, costUsd: null, kind: 'agent', note: `${uses.length} times` },
      actions: [
        action('open_goal', `Open a goal to connect the ${source}`, {
          ticket: {
            title: `Let the fleet read the ${source}`,
            body: [
              sentence,
              '',
              ...uses.map((u) => `- ${u.goal === null ? '' : `#${u.goal}: `}${u.line}`),
              '',
              `Connect the ${source} as a source the fleet can read, so these answers are found there rather than asked for.`,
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

/** The source used most often beside these gaps, ties broken by name; null when none has one. */
function topSource(all: readonly LabelUse[], gaps: readonly LabelUse[]): string | null {
  const subjects = new Set(gaps.map((g) => g.subject));
  const counts = new Map<string, number>();
  for (const u of all)
    if (u.question === 'source' && subjects.has(u.subject)) counts.set(u.label, (counts.get(u.label) ?? 0) + 1);
  const ranked = [...counts].sort(([a, n], [b, m]) => m - n || a.localeCompare(b));
  return ranked[0]?.[0] ?? null;
}

/** Over a third of a question's labels in the window are `other`: a reason the list lacks. */
export function otherOverused(input: FindingsInput): Detected {
  if (input.labelUses.length === 0) return { counted: false, found: [] };
  const found: Draft[] = [];
  for (const question of Object.keys(QUESTION_WORDS) as LabelQuestion[]) {
    const uses = input.labelUses.filter((u) => u.question === question);
    const others = uses.filter((u) => u.label === 'other');
    if (uses.length < OTHER_MIN_USES || others.length <= uses.length * OTHER_SHARE) continue;
    found.push({
      subject: `labels:${question}`,
      goal: null,
      lines: [
        line(
          'other_overused',
          `\`other\` was ${others.length} of the ${uses.length} ${QUESTION_WORDS[question]} labels this week.`,
          others
            .slice(-LINES_SHOWN)
            .map((u) => u.line)
            .join(' · '),
        ),
      ],
      cost: { agentMs: 0, costUsd: null, kind: 'agent', note: `${others.length} unlabelled` },
      actions: [action('labels', 'Decide the labels')],
    });
  }
  return { counted: true, found };
}
