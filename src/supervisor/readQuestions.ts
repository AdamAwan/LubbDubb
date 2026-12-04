import { createHash } from 'node:crypto';
import { lastJsonObject } from '../agents/jsonAnswer.js';
import type { ErrorRecorder } from '../errorLog.js';
import { readLabel } from '../sources/condition.js';
import type { QuestionBrain } from '../sources/questionBrain.js';
import type { SourceReads } from '../sources/reads.js';
import type { Store } from '../store/store.js';
import type { QuestionAnswer, QuestionQuote, ReadQuestion, ReadRow, ReadRun, ReadSpec } from '../types.js';
import type { SupervisorEvents } from './events.js';

// → docs/spec/26-source-reads.md#questions

/** What a question's turn is handed at most; the items past it are named, not sent. */
const MESSAGE_MAX = 60_000;
const QUOTES_MAX = 10;
const QUOTE_MAX = 500;

interface Deps {
  store: Store;
  reads: SourceReads;
  events: SupervisorEvents;
  /** Null where no reading turn can run: every question answers `unknown`. */
  brain: QuestionBrain | null;
  errors: ErrorRecorder;
}

interface Answer {
  answer: QuestionAnswer;
  why: string;
  quotes: QuestionQuote[];
}

function itemText(row: ReadRow): string {
  const { text, link, ...rest } = row;
  const head = typeof link === 'string' ? `link: ${link}\n` : '';
  const body = typeof text === 'string' ? text : '';
  const other = Object.keys(rest).length > 0 ? `${JSON.stringify(rest)}\n` : '';
  return `${head}${other}${body}`.trim();
}

/** The question and the items, as the turn's user message; never a placeholder in the prompt. */
function questionMessage(question: string, rows: readonly ReadRow[]): string {
  const parts = [`# Question\n\n${question}\n\n# Items (${String(rows.length)})`];
  let size = parts[0]!.length;
  let sent = 0;
  for (const row of rows) {
    const block = `\n\n## Item ${String(sent + 1)}\n\n${itemText(row)}`;
    if (size + block.length > MESSAGE_MAX) break;
    parts.push(block);
    size += block.length;
    sent += 1;
  }
  if (sent < rows.length) parts.push(`\n\n(${String(rows.length - sent)} more items were cut to fit.)`);
  return parts.join('');
}

function parseAnswer(text: string | undefined): Answer | null {
  const raw = lastJsonObject(text ?? '') as { answer?: unknown; why?: unknown; quotes?: unknown } | null;
  if (raw === null || (raw.answer !== 'yes' && raw.answer !== 'no' && raw.answer !== 'unknown')) return null;
  const quotes = (Array.isArray(raw.quotes) ? (raw.quotes as unknown[]) : [])
    .filter((q): q is { text: string; link?: unknown } => typeof (q as { text?: unknown }).text === 'string')
    .slice(0, QUOTES_MAX)
    .map((q) => ({ text: q.text.slice(0, QUOTE_MAX), link: typeof q.link === 'string' ? q.link : null }));
  return { answer: raw.answer, why: typeof raw.why === 'string' ? raw.why : '', quotes };
}

function itemsKey(question: string, rows: readonly ReadRow[]): string {
  return createHash('sha256')
    .update(JSON.stringify([question.trim(), rows]))
    .digest('hex');
}

/**
 * Asks fixed questions of what a read found, in a cheap reading turn, one at a time. Nothing waits on
 * it: `question_ask` is answered by a `question_answered` event.
 */
export class ReadQuestions {
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: Deps) {}

  /** Why this read cannot carry a question, or null. */
  refusal(spec: ReadSpec): string | null {
    if (this.deps.reads.script(spec)?.personal === true)
      return 'a personal script is a lookup only: no question is asked of its rows';
    return this.deps.reads.refusal(spec);
  }

  /** Opens it and answers it beside the wake, with a `question_answered` event to its owner. */
  ask(owner: number, spec: ReadSpec, question: string, reason: string): ReadQuestion {
    const open = this.deps.store.readQuestions.open({ owner, standing: null, question, reason, spec });
    this.queue(async () => {
      const { run } = await this.deps.reads.run(owner, spec);
      this.tell(await this.answerOver(open, run));
    });
    return open;
  }

  /** A standing read's question over the reading it just took, waited on by the desk that runs it. */
  askOf(owner: number, standing: number, question: string, reason: string, run: ReadRun): Promise<ReadQuestion> {
    const open = this.deps.store.readQuestions.open({ owner, standing, question, reason, spec: run.spec });
    return this.queue(() => this.answerOver(open, run));
  }

  /** Answers every question a restart left open as `unknown`, so none waits for good. */
  recover(): void {
    for (const q of this.deps.store.readQuestions.asking()) {
      const answered = this.record(q, null, null, {
        answer: 'unknown',
        why: 'the harness restarted before it was answered',
        quotes: [],
      });
      if (answered.standing === null) this.tell(answered);
    }
  }

  /** @public resolves once every question asked so far has its answer; tests read the store after it */
  async settled(): Promise<void> {
    await this.chain;
  }

  private queue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.chain.then(work);
    this.chain = next.catch((err: unknown) => {
      this.deps.errors.record({ source: 'cycle', message: `a source question failed: ${(err as Error).message}` });
    });
    return next;
  }

  private async answerOver(q: ReadQuestion, run: ReadRun): Promise<ReadQuestion> {
    if (run.status !== 'answered')
      return this.record(q, run, null, {
        answer: 'unknown',
        why: `the read answered unknown: ${run.detail ?? run.summary}`,
        quotes: [],
      });
    const rows = run.rows ?? [];
    if (rows.length === 0)
      return this.record(q, run, null, { answer: 'no', why: 'the read found no items', quotes: [] });
    const key = itemsKey(q.question, rows);
    const before = this.deps.store.readQuestions.answeredBefore(key);
    if (before !== null && before.answer !== null)
      return this.record(q, run, key, { answer: before.answer, why: before.why ?? '', quotes: before.quotes }, true);
    return this.record(q, run, key, await this.turn(q.question, rows));
  }

  private async turn(question: string, rows: readonly ReadRow[]): Promise<Answer> {
    const brain = this.deps.brain;
    if (brain === null) return { answer: 'unknown', why: 'no reading turn can run here', quotes: [] };
    const outcome = await brain.ask(questionMessage(question, rows));
    if (outcome.kind === 'limited') return { answer: 'unknown', why: 'the reading turn hit a usage limit', quotes: [] };
    if (outcome.kind === 'failed')
      return { answer: 'unknown', why: `the reading turn failed: ${outcome.why}`, quotes: [] };
    return parseAnswer(outcome.text) ?? { answer: 'unknown', why: 'the reading turn gave no answer', quotes: [] };
  }

  private record(
    q: ReadQuestion,
    run: ReadRun | null,
    key: string | null,
    answer: Answer,
    fromRecord = false,
  ): ReadQuestion {
    return (
      this.deps.store.readQuestions.answer(q.id, { runId: run?.id ?? null, itemsKey: key, ...answer, fromRecord }) ?? q
    );
  }

  private tell(q: ReadQuestion): void {
    this.deps.events.enqueue({
      goal: q.owner,
      kind: 'question_answered',
      summary: `question #${String(q.id)} on ${readLabel(q.spec)} "${q.question}": ${q.answer ?? 'unknown'} — ${q.why ?? ''}`,
      payload: {
        question: q.id,
        answer: q.answer,
        why: q.why,
        quotes: q.quotes,
        run: q.runId,
        reason: q.reason,
        fromRecord: q.fromRecord,
      },
      dedupeKey: `question:${String(q.id)}`,
    });
  }
}
