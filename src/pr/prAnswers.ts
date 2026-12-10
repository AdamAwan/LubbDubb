import { ANSWERS_END, ANSWERS_START, withoutAnswersBlock } from './prAnswersBlock.js';
import { issueForPr } from './prIssue.js';
import { prState } from './prHealth.js';
import { DESCRIPTION_PROMPTS, descriptionInBody, normaliseBody } from './prDescription.js';
import type { Issue, PrAnswer, PrAnswerQuestion, PrAnswers, PrAnswersOwed, PullRequest } from '../types.js';

// → docs/spec/41-answers-on-a-pull-request.md

export const PR_ANSWER_QUESTIONS: readonly PrAnswerQuestion[] = ['asked-for', 'undone', 'missing', 'reach'];

export const PR_ANSWERS = { maxChars: 600, maxLookAt: 10, maxPathChars: 200 } as const;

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

/** The marked block the harness writes into a pull request body. Never carries a `---` rule. */
export function renderAnswersBlock(record: Pick<PrAnswers, 'headSha' | 'answers' | 'lookAt'>): string {
  const lines = [
    ANSWERS_START,
    `**The four questions, answered by LubbDubb** — _read from the diff at \`${record.headSha.slice(0, 7)}\`; ` +
      'a person did not write these._',
    '',
  ];
  for (const question of PR_ANSWER_QUESTIONS) lines.push(answerLine(question, record.answers[question]));
  if (record.lookAt.length > 0)
    lines.push(`- **Read closely:** ${record.lookAt.map((p) => `\`${oneLine(p).replace(/`/g, '')}\``).join(', ')}`);
  lines.push('', ANSWERS_END);
  return lines.join('\n');
}

function answerLine(question: PrAnswerQuestion, answer: PrAnswer): string {
  const asked = `**${DESCRIPTION_PROMPTS[question]}**`;
  if (answer.kind === 'unknown') return `- ${asked} **Unknown** — ${oneLine(answer.why)}`;
  return `- ${asked} ${oneLine(answer.answer)} _Rests on: ${oneLine(answer.restsOn)}_`;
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

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/---+/g, '—').trim();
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
