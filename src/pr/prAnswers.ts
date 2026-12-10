import { ANSWERS_END, ANSWERS_START, withoutAnswersBlock } from './prAnswersBlock.js';
import { issueForPr } from './prIssue.js';
import { prState } from './prHealth.js';
import { descriptionInBody, normaliseBody } from './prDescription.js';
import type { PrAnswerBounds } from './prAnswersPolicy.js';
import type {
  Issue,
  PrAnswer,
  PrAnswerLevel,
  PrAnswerQuestion,
  PrAnswers,
  PrAnswersOwed,
  PullRequest,
} from '../types.js';

// → docs/spec/41-answers-on-a-pull-request.md

export const PR_ANSWER_QUESTIONS: readonly PrAnswerQuestion[] = ['asked-for', 'undone', 'missing', 'reach'];

export const PR_ANSWERS = { maxLookAt: 10, maxPathChars: 200 } as const;

export const PR_ANSWER_LEVELS: readonly PrAnswerLevel[] = ['clear', 'look', 'stop'];

const LIGHTS: Readonly<Record<PrAnswerLevel, string>> = { clear: '🟢', look: '🟡', stop: '🔴' };

const UNKNOWN_LIGHT = '⚪';

/** The short label each question carries in the table. */
const QUESTION_LABELS: Readonly<Record<PrAnswerQuestion, string>> = {
  'asked-for': 'Asked for?',
  undone: 'Can’t undo?',
  missing: 'Missing?',
  reach: 'Reach?',
};

export function answersOrigin(prNumber: number, headSha: string): string {
  return `pr:${prNumber}:answers:${headSha}`;
}

export function answersBranch(prNumber: number): string {
  return `answers/pr/${prNumber}`;
}

/** The pull request and head commit a `pr-answers` dispatch was sent for, or null for any other origin. */
export function answersTarget(originRef: string | null): { prNumber: number; headSha: string } | null {
  const match = /^pr:(\d+):answers:([0-9a-f]{7,64})$/.exec(originRef ?? '');
  return match === null ? null : { prNumber: Number(match[1]), headSha: match[2]! };
}

export function isAnswersOriginOf(prNumber: number, originRef: string): boolean {
  return originRef.startsWith(`pr:${prNumber}:answers:`);
}

/** The marked block the harness writes into a pull request body: a table, one row a question. Never carries a `---` rule. */
export function renderAnswersBlock(record: Pick<PrAnswers, 'headSha' | 'answers' | 'lookAt'>): string {
  const lines = [
    ANSWERS_START,
    `**The four questions, answered by LubbDubb** — _read from the diff at \`${record.headSha.slice(0, 7)}\`; ` +
      'a person did not write these._',
    '',
    '| | Question | Answer | Rests on |',
    '|:-:|:--|:--|:--|',
  ];
  for (const question of PR_ANSWER_QUESTIONS) lines.push(answerRow(question, record.answers[question]));
  if (record.lookAt.length > 0)
    lines.push('', `👀 **Read closely:** ${record.lookAt.map((p) => `\`${cell(p).replace(/`/g, '')}\``).join(', ')}`);
  lines.push('', ANSWERS_END);
  return lines.join('\n');
}

function answerRow(question: PrAnswerQuestion, answer: PrAnswer): string {
  const asked = `**${QUESTION_LABELS[question]}**`;
  if (answer.kind === 'unknown') return `| ${UNKNOWN_LIGHT} | ${asked} | **Unknown.** ${cell(answer.why)} | — |`;
  const light = answer.level === undefined ? '' : LIGHTS[answer.level];
  const verdict = answer.verdict === undefined ? '' : `**${cell(answer.verdict)}** `;
  return `| ${light} | ${asked} | ${verdict}${cell(answer.answer)} | ${cell(answer.restsOn)} |`;
}

/** How to fill `level` and `verdict`, and the bounds `pr_answers` holds each field to. Appended to the prompt. */
export function answersFormNote(bounds: PrAnswerBounds): string {
  return (
    '\n\n## Level and verdict\n\n' +
    'Each answer also carries a `level` and a `verdict`. The harness draws the answers as a table with a ' +
    'light per row, from `level`: never type a light or an emoji yourself.\n' +
    '- `level` — `clear` when a reviewer can take the answer as read, `look` when it is worth a reviewer’s ' +
    'read, `stop` when it must be read before merge. Unless the project’s skill says otherwise, `stop` is ' +
    'for something a revert does not undo or a path every customer uses.\n' +
    `- \`verdict\` — a few words, at most ${bounds.maxVerdictChars} characters, that carry the answer on ` +
    'their own, without the light: "Nothing.", "Yes, one difference.", "A test for the largest file".\n\n' +
    `An \`answer\` is at most ${bounds.maxAnswerChars} characters and \`restsOn\` at most ` +
    `${bounds.maxRestsOnChars}; \`unknown\` takes no level. A field past its bound is refused, not cut, ` +
    'so write it short the first time.'
  );
}

/** A path the answers named, as a repository-relative file or folder: no leading `./` or `/`, no trailing `/`. */
export function lookAtPath(raw: string): string {
  return raw
    .trim()
    .replace(/^(\.\/|\/)+/, '')
    .replace(/\/+$/, '');
}

/** Whether `path` is one of the named files, or under one of the named folders. */
export function lookAtCovers(lookAt: readonly string[], path: string): boolean {
  const file = lookAtPath(path);
  return lookAt.some((p) => {
    const named = lookAtPath(p);
    return named !== '' && (file === named || file.startsWith(`${named}/`));
  });
}

/** One table cell: a single line, pipes escaped, no `---` rule. */
function cell(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/---+/g, '—').replace(/\|/g, '\\|').trim();
}

/**
 * The open, watched pull requests owed answers on their current head: each has a description and
 * no answers for that head commit. A pull request the harness opened is described when its body
 * carries text above the footer; one a person opened, when its body carries anything at all.
 */
export function prsOwedAnswers(input: {
  pullRequests: readonly PullRequest[];
  issues: Issue[];
  answeredHeads: ReadonlyMap<number, string>;
  /** The parts that opened a pull request, with the footer each was opened with. */
  bodiesOnRecord: readonly { prNumber: number; originRef: string; tail: string }[];
  /** Pull requests with a description or draft not yet written onto them. */
  owed: ReadonlySet<number>;
}): PrAnswersOwed[] {
  const records = new Map(input.bodiesOnRecord.map((b) => [b.prNumber, b]));
  const out: PrAnswersOwed[] = [];
  for (const pr of input.pullRequests) {
    if (prState(pr) !== 'open' || pr.headSha === undefined || pr.body === undefined) continue;
    if (input.answeredHeads.get(pr.number) === pr.headSha) continue;
    const record = records.get(pr.number);
    const described =
      record === undefined
        ? normaliseBody(withoutAnswersBlock(pr.body)) !== ''
        : input.owed.has(pr.number) || descriptionInBody(pr.body, record.tail) !== null;
    if (!described) continue;
    out.push({
      prNumber: pr.number,
      headSha: pr.headSha,
      issueNumber: issueForPr(pr, input.issues)?.number ?? null,
      partOrigin: record?.originRef ?? null,
    });
  }
  return out;
}
