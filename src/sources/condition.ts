import type { ConditionOp, QuestionAnswer, ReadCondition, Reading, ReadSpec, SourceScript } from '../types.js';

// → docs/spec/26-source-reads.md#conditions

/** The number a condition tests: `rows` is the row count, `seen` the reading's, anything else one of its values. */
function fieldOf(reading: Reading, field: string): number | null {
  if (field === 'rows') return reading.rowCount;
  if (field === 'seen') return reading.seen;
  return reading.values[field] ?? null;
}

function compare(left: number, op: ConditionOp, right: number): boolean {
  switch (op) {
    case '>':
      return left > right;
    case '>=':
      return left >= right;
    case '<':
      return left < right;
    case '<=':
      return left <= right;
    case '=':
      return left === right;
    case '!=':
      return left !== right;
  }
}

/**
 * Whether a reading matches. Arithmetic, never a judgement; an `unknown` reading matches nothing, so
 * no condition that means _all well_ is ever met by a read that could not tell. `changed` compares the
 * summary with the last answered one, and a first reading has nothing to differ from. `yes` is the
 * prompt's answer, which an `unknown` answer never is.
 */
export function conditionMatches(
  condition: ReadCondition,
  reading: Reading,
  lastAnswered: string | null,
  answer: QuestionAnswer | null = null,
): boolean {
  if (reading.status !== 'answered') return false;
  switch (condition.kind) {
    case 'always':
      return true;
    case 'changed':
      return lastAnswered !== null && reading.summary !== lastAnswered;
    case 'verdict':
      return reading.verdict === condition.is;
    case 'number': {
      const value = fieldOf(reading, condition.field);
      return value !== null && compare(value, condition.op, condition.value);
    }
    case 'yes':
      return answer === 'yes';
  }
}

/** Whether every match is its own news, rather than one per episode. */
export function eachReadingIsNews(condition: ReadCondition): boolean {
  return condition.kind === 'always' || condition.kind === 'changed';
}

/** Why a condition cannot be tested on this read, or null. A read with a prompt matches on its yes alone. */
export function conditionRefusal(
  condition: ReadCondition,
  script: SourceScript | null,
  prompt: string | null = null,
): string | null {
  if (prompt !== null && condition.kind !== 'yes') return 'a read with a prompt takes the condition yes';
  if (prompt === null && condition.kind === 'yes') return 'the condition yes needs a prompt';
  if (condition.kind === 'verdict' && script?.kind !== 'check') return 'a verdict condition needs a check script';
  return null;
}

export function conditionText(condition: ReadCondition): string {
  switch (condition.kind) {
    case 'always':
      return 'every reading';
    case 'changed':
      return 'when the summary changes';
    case 'verdict':
      return `verdict = ${condition.is}`;
    case 'number':
      return `${condition.field} ${condition.op} ${String(condition.value)}`;
    case 'yes':
      return 'when the prompt answers yes';
  }
}

export function readLabel(spec: ReadSpec): string {
  if (spec.kind === 'script') return spec.script;
  if (spec.kind === 'discussion') return `the discussion of #${String(spec.issue)}`;
  return `a query on ${spec.source}`;
}
