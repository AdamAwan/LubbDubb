import type { AppState, SupervisorLine, SupervisorSection, WaitingQuestion } from '../types.js';
import { isUrgent, type NeedRow } from './needsYou.js';
import { quickAnswer } from './quickAnswer.js';
import { assignAskOf } from './askGroups.js';

// → docs/spec/needs-you.md#home

type AttentionOpen = { kind: 'ask'; id: string } | { kind: 'supervisor'; key: number } | { kind: 'needs' };

/** One thing Home puts in front of the operator, and where pressing it goes. */
export interface AttentionItem {
  key: string;
  tone: 'red' | 'amber';
  label: string;
  title: string;
  detail: string | null;
  goalRef: string | null;
  /** When a waiting question passes on to the owner above, or to the operator. */
  passesOnAt: string | null;
  open: AttentionOpen;
}

const HOME_ATTENTION = 5;

/** Whether an ask is answered by one press on its own row, as the goal page draws it. */
const answersOnRow = (row: NeedRow, state: AppState): boolean =>
  quickAnswer(row, state) !== null || assignAskOf(row, state) !== null;

/**
 * The queue split for Home: the asks answered on their row, to rattle through there, and the rest,
 * which need sitting down with on Needs you. Each keeps the queue's order.
 */
export function quickAsks(needs: readonly NeedRow[], state: AppState): { quick: NeedRow[]; rest: NeedRow[] } {
  const quick: NeedRow[] = [];
  const rest: NeedRow[] = [];
  for (const row of needs) (answersOnRow(row, state) ? quick : rest).push(row);
  return { quick, rest };
}

function supervisorName(line: SupervisorLine, section: SupervisorSection): string {
  if (line.goal === 0) return 'The fleet’s supervisor';
  const module = section.modules.find((m) => m.goal === line.goal);
  if (module !== undefined) return `The ${module.name} module’s supervisor`;
  const feature = section.features.find((f) => f.goal === line.goal);
  if (feature !== undefined) return `${feature.title ?? `Feature #${feature.goal}`}’s supervisor`;
  return `#${line.goal}’s supervisor`;
}

function question(q: WaitingQuestion, owner: string, key: number): AttentionItem {
  return {
    key: `question:${q.id}`,
    tone: 'amber',
    label: 'question',
    title: `${owner} asks: ${q.prompt}`,
    detail: null,
    goalRef: q.goal === null ? null : `issue:${q.goal}`,
    passesOnAt: q.passesOnAt,
    open: { kind: 'supervisor', key },
  };
}

/**
 * The short list Home leads with: urgent asks, supervisors whose wakes fail, questions waiting on an
 * owner before they pass on, then a line for the rest of the queue — most pressing first, five at most.
 */
export function homeAttention(needs: readonly NeedRow[], section: SupervisorSection): AttentionItem[] {
  const urgent = needs.filter(isUrgent);
  const items: AttentionItem[] = urgent.map((row) => ({
    key: `ask:${row.id}`,
    tone: 'red',
    label: 'urgent ask',
    title: row.summary ?? row.title,
    detail: row.priority?.reason ?? null,
    goalRef: row.goalRef,
    passesOnAt: null,
    open: { kind: 'ask', id: row.id },
  }));
  const lines = [
    ...(section.fleet === null ? [] : [section.fleet]),
    ...section.modules,
    ...section.features,
    ...section.supervisors,
  ];
  for (const line of lines.filter((l) => l.failedWakes > 0))
    items.push({
      key: `failing:${line.goal}`,
      tone: 'red',
      label: 'wakes failing',
      title: `${supervisorName(line, section)} cannot wake`,
      detail: line.lastWord?.text ?? null,
      goalRef: line.goal > 0 ? `issue:${line.goal}` : null,
      passesOnAt: null,
      open: { kind: 'supervisor', key: line.goal },
    });
  const questions = [
    ...section.features.flatMap((f) => f.questions.map((q) => question(q, f.title ?? `Feature #${f.goal}`, f.goal))),
    ...section.supervisors.flatMap((s) => s.questions.map((q) => question(q, `#${s.goal}`, s.goal))),
    ...section.modules.flatMap((m) => m.questions.map((q) => question(q, `Module ${m.name}`, m.goal))),
  ].sort((a, b) => (a.passesOnAt ?? '').localeCompare(b.passesOnAt ?? ''));
  items.push(...questions);
  const rest = needs.length - urgent.length;
  const shown = items.slice(0, rest > 0 ? HOME_ATTENTION - 1 : HOME_ATTENTION);
  if (rest > 0)
    shown.push({
      key: 'needs',
      tone: 'amber',
      label: 'asks',
      title: `${rest} ${urgent.length > 0 ? 'other ' : ''}${rest === 1 ? 'ask waits' : 'asks wait'} on you`,
      detail: null,
      goalRef: null,
      passesOnAt: null,
      open: { kind: 'needs' },
    });
  return shown;
}
