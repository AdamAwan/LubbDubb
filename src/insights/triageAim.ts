import type { ReviewAreaRule } from '../config/config.js';
import { areasForPath } from '../review/areas.js';
import type { LabelCount, LabelUse, PrThreadLabel, TriageAim } from '../types.js';
import { within } from './agentTime.js';
import { action, line, type Detected } from './findingParts.js';
import type { FindingsInput } from './findings.js';
import { threadSubject } from './labels.js';

// → docs/spec/25-insights.md#did-review-triage-point-the-right-way

const AIM_MS = 14 * 24 * 3_600_000;
/** The review-comment kinds that are a real fault in the change, the ones triage exists to point at. */
const FAULT_KINDS: ReadonlySet<string> = new Set(['bug', 'security']);
const MIN_OUTSIDE = 3;

/** A bug or security review thread, where it was, and whether the answers had pointed there. */
export interface AimedThread {
  pr: number;
  at: number;
  /** The review area it falls in: the first configured area for its path, else its folder. */
  where: string;
  pointed: boolean | null;
}

/** A path's folder, two levels deep: `src/billing/charge.ts` is `src/billing`. */
function folderOf(path: string): string {
  const parts = path.split('/');
  return parts.length <= 1 ? path : parts.slice(0, Math.min(2, parts.length - 1)).join('/');
}

/** The answered review threads a reviewer marked `bug` or `security`. */
export function aimedThreads(
  threadLabels: readonly PrThreadLabel[],
  labelUses: readonly LabelUse[],
  rules: readonly ReviewAreaRule[],
): AimedThread[] {
  const kinds = new Map(
    labelUses.filter((u) => u.question === 'review_comment').map((u) => [u.subject, u.label] as const),
  );
  return threadLabels.flatMap((t) => {
    const kind = kinds.get(threadSubject(t.prNumber, t.threadId));
    if (kind === undefined || !FAULT_KINDS.has(kind)) return [];
    const where = t.path === null ? 'no file' : (areasForPath(t.path, rules)?.[0] ?? folderOf(t.path));
    return [{ pr: t.prNumber, at: Date.parse(t.answeredAt), where, pointed: t.pointed }];
  });
}

function count(threads: readonly AimedThread[], from: number, to: number) {
  const of = threads.filter((t) => within(t.at, from, to));
  return {
    of,
    inside: of.filter((t) => t.pointed === true).length,
    outside: of.filter((t) => t.pointed === false).length,
    unaimed: of.filter((t) => t.pointed === null).length,
  };
}

function outsideByArea(threads: readonly AimedThread[]): LabelCount[] {
  const by = new Map<string, number>();
  for (const t of threads) if (t.pointed === false) by.set(t.where, (by.get(t.where) ?? 0) + 1);
  return [...by]
    .map(([label, n]) => ({ label, count: n }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** The fortnight to `now` against the fortnight before. */
export function buildTriageAim(threads: readonly AimedThread[], now: number): TriageAim {
  const window = { from: now - AIM_MS, to: now };
  const c = count(threads, window.from, window.to);
  const prior = count(threads, now - 2 * AIM_MS, window.from);
  return {
    window: { from: new Date(window.from).toISOString(), to: new Date(window.to).toISOString() },
    inside: c.inside,
    outside: c.outside,
    unaimed: c.unaimed,
    before: { inside: prior.inside, outside: prior.outside },
    outsideByArea: outsideByArea(c.of),
  };
}

/** An area where three or more bug or security threads in the fortnight fell outside where the answers pointed. */
export function triageMissed(input: FindingsInput): Detected {
  const to = input.window.to;
  const c = count(input.aimed, to - AIM_MS, to);
  if (c.inside + c.outside === 0) return { counted: false, found: [] };
  const found = outsideByArea(c.of)
    .filter((a) => a.count >= MIN_OUTSIDE)
    .map((a) => {
      const prs = [...new Set(c.of.filter((t) => t.pointed === false && t.where === a.label).map((t) => t.pr))].sort(
        (x, y) => x - y,
      );
      const sentence = `Bugs keep turning up in ${a.label} where the pull request answers did not point.`;
      const detail =
        `${a.count} bug or security threads there in the fortnight were outside every path the answers said to ` +
        `read closely, on ${prs.map((p) => `PR #${p}`).join(', ')}. Over all areas: ${c.inside} inside, ${c.outside} outside.`;
      return {
        subject: `triage:${a.label}`,
        goal: null,
        lines: [line('triage_missed', sentence, detail)],
        cost: { agentMs: 0, costUsd: null, kind: 'agent' as const, note: `${a.count} missed` },
        actions: [
          action('open_goal', `Open a goal to point the answers at ${a.label}`, {
            ticket: {
              title: `Teach the pull request answers to read ${a.label} closely`,
              body: [
                sentence,
                '',
                detail,
                '',
                `Say in the project's \`lubbdubb-pr-answers\` skill, under where to look, what makes ${a.label} ` +
                  'risky and when a change there should be named under "read closely".',
                '',
                'Filed from Insights by LubbDubb.',
              ].join('\n'),
            },
          }),
        ],
      };
    });
  return { counted: true, found };
}

/** Bug or security threads in one area outside where the answers pointed, over the window: a before-and-after's count. */
export function outsideIn(input: FindingsInput, area: string): number {
  return input.aimed.filter(
    (t) => t.pointed === false && t.where === area && within(t.at, input.window.from, input.window.to),
  ).length;
}
