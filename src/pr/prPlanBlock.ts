import type { Plan, PlanPart } from '../types.js';

// → docs/spec/27-pull-request-descriptions.md#before-it-is-described-the-plan

const PLAN_START = '<!-- lubbdubb:plan -->';
const PLAN_END = '<!-- /lubbdubb:plan -->';

const PLAN_NOTE =
  '_Nobody has described this change yet. This is the plan it was built from, written before the code. ' +
  'It is replaced when the description is written._';

/**
 * What a pull request was asked to do, put above its footer until somebody describes it.
 * Null when the plan gives nothing to show.
 */
export function renderPlanBlock(plan: Pick<Plan, 'diagnosis'> | null, part: PlanPart): string | null {
  const lines: string[] = [];
  const add = (label: string, value: string | null | undefined): void => {
    const text = value?.trim();
    if (text) lines.push(`**${label}**`, '', text, '');
  };
  add('The problem', plan?.diagnosis);
  add('This part', part.title);
  add('Done when', part.acceptance);
  add('Where', part.scope);
  if (lines.length === 0) return null;
  return [PLAN_START, PLAN_NOTE, '', ...lines, PLAN_END].join('\n');
}

/** `text` with any plan block taken out: the harness's own words are never read as a description. */
export function withoutPlanBlock(text: string): string {
  const start = text.indexOf(PLAN_START);
  if (start < 0) return text;
  const end = text.indexOf(PLAN_END, start);
  const after = end < 0 ? '' : text.slice(end + PLAN_END.length);
  return `${text.slice(0, start)}\n\n${after}`.trim();
}
