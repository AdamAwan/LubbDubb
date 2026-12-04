import type { Finding, FindingAction, FindingCheck, FindingLine } from '../types.js';

// → docs/spec/25-insights.md#findings

export type Draft = Omit<Finding, 'acted'>;

export interface Detected {
  /** Whether anything was there to count; a check that counted nothing is never called fine. */
  counted: boolean;
  found: Draft[];
}

export function line(check: FindingCheck, sentence: string, detail: string | null, goals: number[] = []): FindingLine {
  return { check, filedBy: 'lubbdubb', filer: null, sentence, detail, goals };
}

export function action(kind: FindingAction['kind'], label: string, extra: Partial<FindingAction> = {}): FindingAction {
  const goal = extra.goal ?? null;
  const configTab = extra.configTab ?? null;
  const id = goal !== null ? `${kind}:${goal}` : configTab !== null ? `${kind}:${configTab}` : kind;
  return { id, kind, label, goal, configTab, ticket: extra.ticket ?? null };
}
