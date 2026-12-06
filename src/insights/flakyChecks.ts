import type { CheckVerdict } from '../types.js';
import { within } from './agentTime.js';
import { action, line, type Detected, type Draft } from './findingParts.js';
import type { FindingsInput } from './findings.js';

// → docs/spec/25-insights.md#flaky-checks

const FLAKY_MIN_PRS = 2;

interface Flip {
  check: string;
  pr: number;
  headSha: string;
  at: number;
}

/** Each time a check went green after red on the same commit, timed when it went green, within the window. */
export function checkFlips(verdicts: readonly CheckVerdict[], from: number, to: number): Flip[] {
  const red = new Set<string>();
  const flips: Flip[] = [];
  for (const v of [...verdicts].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const key = `${v.pr}\u0000${v.check}\u0000${v.headSha}`;
    if (v.status === 'failing') {
      red.add(key);
      continue;
    }
    if (!red.delete(key)) continue;
    const at = Date.parse(v.at);
    if (within(at, from, to)) flips.push({ check: v.check, pr: v.pr, headSha: v.headSha, at });
  }
  return flips;
}

/** A check that went red then green with no new commit, on two pull requests in the window. */
export function flakyCheck(input: FindingsInput): Detected {
  const { from, to } = input.window;
  if (!input.checkVerdicts.some((v) => within(Date.parse(v.at), from, to))) return { counted: false, found: [] };
  const byCheck = new Map<string, Flip[]>();
  for (const flip of checkFlips(input.checkVerdicts, from, to))
    byCheck.set(flip.check, [...(byCheck.get(flip.check) ?? []), flip]);
  const found: Draft[] = [];
  for (const [check, flips] of [...byCheck].sort(([a], [b]) => a.localeCompare(b))) {
    const prs = [...new Set(flips.map((f) => f.pr))].sort((a, b) => a - b);
    if (prs.length < FLAKY_MIN_PRS) continue;
    const sentence = `The ${check} check went red then green with no new commit on ${prs.length} pull requests.`;
    const where = prs.map((pr) => `#${pr}`).join(', ');
    found.push({
      subject: `check:${check}`,
      goal: null,
      lines: [line('flaky_check', sentence, `${flips.length} ${flips.length === 1 ? 'flip' : 'flips'} on ${where}.`)],
      cost: {
        agentMs: 0,
        costUsd: null,
        kind: 'agent',
        note: `${flips.length} ${flips.length === 1 ? 'flip' : 'flips'}`,
      },
      actions: [
        action('open_goal', 'Hand it to the fleet', {
          ticket: {
            title: `Make the ${check} check reliable`,
            body: [
              sentence,
              '',
              ...flips.map((f) => `- #${f.pr} at ${f.headSha.slice(0, 12)}`),
              '',
              'Find why it fails and then passes on the same commit, and make it pass or fail for a reason.',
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
