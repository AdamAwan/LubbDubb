import { z } from 'zod';
import { oneLine } from '../asks/lines.js';
import type { Store } from '../store/store.js';
import type { Label, LabelProposal, LabelQuestion, LabelStatus, LabelToDecide, LabelUse } from '../types.js';

// → docs/spec/insights.md#labels

const OTHER = 'other';
const MAX_PROVISIONAL = 3;
export const MAX_LABELS = 15;
const UNUSED_MS = 30 * 24 * 3_600_000;
const LINE_MAX = 300;
const NAME = /^[a-z][a-z0-9-]{1,29}$/;

export const LABEL_QUESTIONS = [
  'gap',
  'send_back',
  'review_comment',
  'source',
] as const satisfies readonly LabelQuestion[];

/** A declined plan's gap label when nothing was missing: it settles the decline and is never counted as a gap. */
export const NOTHING_MISSING = 'nothing-missing';

/** Everything needed was written down, and LubbDubb or its supervisor still got it wrong. */
export const HARNESS_FAULT = 'harness';

const CORE_LABELS: Record<LabelQuestion, readonly string[]> = {
  gap: [
    'requirement',
    'decision',
    'customer',
    'constraint',
    'access',
    'test-data',
    'design',
    HARNESS_FAULT,
    NOTHING_MISSING,
  ],
  send_back: ['misread', 'incomplete', 'broken', 'convention', 'proof', 'quality'],
  review_comment: ['bug', 'security', 'performance', 'naming', 'style', 'tests', 'design', 'docs', 'scope'],
  source: [
    'ticket',
    'module-doc',
    'plan',
    'test',
    'project-skill',
    'meeting',
    'customer-call',
    'chat',
    'code',
    'nowhere',
  ],
};

const QUESTION_NAME: Record<LabelQuestion, string> = {
  gap: 'gap',
  send_back: 'send-back',
  review_comment: 'review-comment',
  source: 'source',
};

export type ProjectLabels = Partial<Record<LabelQuestion, readonly string[]>>;

export interface LabelDeps {
  store: Pick<Store, 'labels'>;
  projectLabels: ProjectLabels;
}

interface Listed {
  name: string;
  status: LabelStatus;
}

/** The question's list as it stands: core, the project's, approved, provisional, then `other`. */
export function labelList(deps: LabelDeps, question: LabelQuestion): Listed[] {
  const stored = deps.store.labels.stored(question);
  const rejected = new Set(stored.filter((l) => l.status === 'rejected').map((l) => l.name));
  const out: Listed[] = [];
  const add = (name: string, status: LabelStatus): void => {
    if (name === OTHER || rejected.has(name) || out.some((l) => l.name === name)) return;
    out.push({ name, status });
  };
  for (const name of CORE_LABELS[question]) add(name, 'core');
  for (const name of deps.projectLabels[question] ?? []) {
    const clean = name.trim().toLowerCase();
    if (NAME.test(clean)) add(clean, 'project');
  }
  for (const l of stored) if (l.status === 'approved') add(l.name, 'approved');
  for (const l of stored) if (l.status === 'provisional') add(l.name, 'provisional');
  out.push({ name: OTHER, status: 'core' });
  return out;
}

/** The list as a tool description gives it. */
export function labelsText(deps: LabelDeps, question: LabelQuestion): string {
  return labelList(deps, question)
    .map((l) => (l.status === 'provisional' ? `${l.name} (provisional)` : l.name))
    .join(', ');
}

/** The fields every labelling argument takes; `checkChoice` says which combination is valid. */
export function labelChoiceFields(question: LabelQuestion, list: string) {
  return {
    label: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe(`The ${QUESTION_NAME[question]} label, one of: ${list}. Give it with \`line\`, or give \`propose\`.`),
    line: z
      .string()
      .trim()
      .min(1)
      .max(LINE_MAX)
      .optional()
      .describe('One line saying what happened, so the detail behind the label is kept.'),
    propose: z
      .object({
        name: z.string().trim().min(1).describe('A new label: lowercase words joined by hyphens.'),
        foldsInto: z.string().trim().min(1).describe('The label in the list it would fold into, or `other`.'),
        line: z.string().trim().min(1).max(LINE_MAX).describe('One line saying what happened.'),
      })
      .optional()
      .describe(
        `Instead of \`label\`, when \`other\` would hide a reason that recurs: a new label, used at once and put to ` +
          `the operator. Refused past ${MAX_PROVISIONAL} provisional labels or ${MAX_LABELS} labels in all.`,
      ),
  };
}

interface ChoiceArgs {
  label?: string | undefined;
  line?: string | undefined;
  propose?: { name: string; foldsInto: string; line: string } | undefined;
}

export interface CheckedChoice {
  question: LabelQuestion;
  label: string;
  line: string;
  proposal: LabelProposal | null;
}

type Checked = { ok: true; value: CheckedChoice } | { ok: false; error: string };

function oneLineOnly(line: string): boolean {
  return !/[\r\n]/.test(line);
}

/** Whether a labelling argument names a label on the list with its line, or a proposal the caps allow. */
export function checkChoice(deps: LabelDeps, question: LabelQuestion, args: ChoiceArgs, by: string): Checked {
  const what = QUESTION_NAME[question];
  const list = labelList(deps, question);
  if ((args.label === undefined) === (args.propose === undefined))
    return { ok: false, error: `give a ${what} label with its line, or propose a new one — one of the two` };
  if (args.propose === undefined) return checkLabel(deps, question, list, args.label!, args.line);
  return checkProposal(deps, question, list, args.propose, by);
}

function checkLabel(
  deps: LabelDeps,
  question: LabelQuestion,
  list: readonly Listed[],
  given: string,
  line: string | undefined,
): Checked {
  const what = QUESTION_NAME[question];
  const names = list.map((l) => l.name).join(', ');
  const label = given.toLowerCase();
  if (line === undefined) return { ok: false, error: `the ${what} label needs its line` };
  if (!oneLineOnly(line)) return { ok: false, error: 'the line is one line' };
  if (list.some((l) => l.name === label)) return { ok: true, value: { question, label, line, proposal: null } };
  const stored = deps.store.labels.get(question, label);
  if (stored?.status === 'rejected')
    return {
      ok: false,
      error: `"${label}" was rejected and folded into "${stored.foldsInto ?? OTHER}"; the ${what} labels are: ${names}`,
    };
  return { ok: false, error: `"${label}" is not a ${what} label; the list is: ${names}` };
}

function checkProposal(
  deps: LabelDeps,
  question: LabelQuestion,
  list: readonly Listed[],
  propose: NonNullable<ChoiceArgs['propose']>,
  by: string,
): Checked {
  const what = QUESTION_NAME[question];
  const names = list.map((l) => l.name).join(', ');
  const name = propose.name.toLowerCase();
  const { line } = propose;
  if (!oneLineOnly(line)) return { ok: false, error: 'the line is one line' };
  if (!NAME.test(name))
    return { ok: false, error: `"${name}" is not a label name: lowercase words joined by hyphens, 2 to 30 characters` };
  if (list.some((l) => l.name === name))
    return { ok: false, error: `"${name}" is already a ${what} label; give it as label, with its line` };
  if (deps.store.labels.get(question, name)?.status === 'rejected')
    return { ok: false, error: `"${name}" was proposed and rejected; the list is: ${names}` };
  const into = propose.foldsInto.toLowerCase();
  const settled = list.filter((l) => l.status !== 'provisional').map((l) => l.name);
  if (!settled.includes(into))
    return { ok: false, error: `"${into}" is not a settled ${what} label to fold into; one of: ${settled.join(', ')}` };
  const provisional = list.length - settled.length;
  if (provisional >= MAX_PROVISIONAL)
    return {
      ok: false,
      error: `the ${what} labels already hold ${provisional} provisional labels, the most at once until the operator decides; use one of: ${names}`,
    };
  if (list.length >= MAX_LABELS)
    return {
      ok: false,
      error: `the ${what} labels already number ${list.length}, the most a question may hold; use one of: ${names}`,
    };
  return {
    ok: true,
    value: { question, label: name, line, proposal: { question, name, foldsInto: into, line, by } },
  };
}

/** Writes a checked choice's proposal, where it has one; the label to record. */
export function settleChoice(deps: Pick<LabelDeps, 'store'>, choice: CheckedChoice): string {
  if (choice.proposal !== null && deps.store.labels.get(choice.question, choice.proposal.name) === null)
    deps.store.labels.propose(choice.proposal);
  return choice.label;
}

/** The label-use subject of a review thread. */
export function threadSubject(pr: number, thread: string): string {
  return `thread:${pr}:${thread}`;
}

export interface GapLabel {
  label: string;
  line: string;
  by: string;
  /** Where it should have come from, a `source` label; null when nobody judged it. */
  source?: string | null;
}

/** A question reaching the operator as a card records its gap; with no judgement given, `other` and its first line. */
export function recordGap(
  store: Pick<Store, 'labels'>,
  card: { escalationId: string; goal: number | null; prompt: string },
  gap: GapLabel | null,
): LabelUse {
  return recordGapUse(store, `escalation:${card.escalationId}`, card.goal, {
    label: gap?.label ?? OTHER,
    line: gap?.line ?? (oneLine(card.prompt) || '(no question text)'),
    by: gap?.by ?? 'lubbdubb',
    source: gap?.source ?? null,
  });
}

/** Writes a gap use and its source beside it on the same subject; a gap with no source clears an earlier one. */
export function recordGapUse(
  store: Pick<Store, 'labels'>,
  subject: string,
  goal: number | null,
  gap: GapLabel,
): LabelUse {
  const use = store.labels.use({ question: 'gap', label: gap.label, line: gap.line, goal, subject, by: gap.by });
  if (gap.source === undefined || gap.source === null) store.labels.dropUse('source', subject);
  else store.labels.use({ question: 'source', label: gap.source, line: gap.line, goal, subject, by: gap.by });
  return use;
}

/** The gap labels a caller may give: `nothing-missing` only where a declined plan is labelled. */
export function gapLabelsText(deps: LabelDeps, nothingMissing: boolean): string {
  return labelList(deps, 'gap')
    .filter((l) => nothingMissing || l.name !== NOTHING_MISSING)
    .map((l) => (l.status === 'provisional' ? `${l.name} (provisional)` : l.name))
    .join(', ');
}

/** A gap argument's fields: the labelling choice, and an optional source from its own list. */
export function gapChoiceFields(deps: LabelDeps, nothingMissing: boolean) {
  return gapFields(gapLabelsText(deps, nothingMissing), labelsText(deps, 'source'));
}

/** The same fields described with the core lists only, for a tool built before any store is read. */
export function coreGapChoiceFields(nothingMissing: boolean) {
  const gaps = CORE_LABELS.gap.filter((l) => nothingMissing || l !== NOTHING_MISSING);
  return gapFields(
    `${[...gaps, OTHER].join(', ')} (or another the refusal lists)`,
    `${[...CORE_LABELS.source, OTHER].join(', ')} (or another the refusal lists)`,
  );
}

function gapFields(gapList: string, sourceList: string) {
  return {
    ...labelChoiceFields('gap', gapList),
    source: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe(
        `Where the agent should have been able to read what was missing, one of: ${sourceList}. ` +
          'Leave it out when you cannot tell.',
      ),
  };
}

export interface GapArgs extends ChoiceArgs {
  source?: string | undefined;
}

export interface CheckedGap {
  choice: CheckedChoice;
  source: string | null;
}

/** Checks a gap argument and its source; `nothing-missing` is refused unless `nothingMissing`. */
export function checkGap(
  deps: LabelDeps,
  args: GapArgs,
  by: string,
  nothingMissing: boolean,
): { ok: true; value: CheckedGap } | { ok: false; error: string } {
  const choice = checkChoice(deps, 'gap', args, by);
  if (!choice.ok) return choice;
  if (!nothingMissing && choice.value.label === NOTHING_MISSING)
    return { ok: false, error: `"${NOTHING_MISSING}" is not for a question passed on: say what was missing` };
  if (args.source === undefined) return { ok: true, value: { choice: choice.value, source: null } };
  const source = checkSource(deps, args.source);
  if (!source.ok) return source;
  if (choice.value.label === NOTHING_MISSING) return { ok: false, error: `"${NOTHING_MISSING}" takes no source` };
  return { ok: true, value: { choice: choice.value, source: source.value } };
}

/** A source named by a caller, checked against its list; never proposed. */
export function checkSource(
  deps: LabelDeps,
  given: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const source = given.toLowerCase();
  const names = labelList(deps, 'source').map((l) => l.name);
  if (!names.includes(source))
    return { ok: false, error: `"${source}" is not a source; the list is: ${names.join(', ')}` };
  return { ok: true, value: source };
}

/** Settles a checked gap's proposal and records it with its source. */
export function settleGap(
  deps: Pick<LabelDeps, 'store'>,
  subject: string,
  goal: number | null,
  gap: CheckedGap,
  by: string,
): LabelUse {
  const label = settleChoice(deps, gap.choice);
  return recordGapUse(deps.store, subject, goal, { label, line: gap.choice.line, by, source: gap.source });
}

/** The provisional labels to approve or fold, and the approved ones unused for thirty days. */
export function labelsToDecide(deps: LabelDeps, now: number): LabelToDecide[] {
  const out: LabelToDecide[] = [];
  for (const question of LABEL_QUESTIONS) {
    const list = labelList(deps, question);
    const tally = deps.store.labels.tally(question);
    for (const label of deps.store.labels.stored(question)) {
      const used = tally.get(label.name);
      const folds = list.filter((l) => l.status !== 'provisional' && l.name !== label.name).map((l) => l.name);
      const row = (ask: LabelToDecide['ask']): LabelToDecide => ({
        question,
        name: label.name,
        ask,
        foldsInto: label.foldsInto,
        line: label.line,
        proposedBy: label.proposedBy,
        uses: used?.uses ?? 0,
        lastUsedAt: used?.lastAt ?? null,
        folds,
      });
      if (label.status === 'provisional') out.push(row('provisional'));
      else if (label.status === 'approved' && unused(label, used?.lastAt ?? null, now)) out.push(row('unused'));
    }
  }
  return out;
}

function unused(label: Label, lastAt: string | null, now: number): boolean {
  const since = lastAt ?? label.decidedAt ?? label.proposedAt;
  return since !== null && now - Date.parse(since) >= UNUSED_MS;
}

export type LabelDecision =
  | { question: LabelQuestion; name: string; decision: 'approve' }
  | { question: LabelQuestion; name: string; decision: 'reject'; into: string };

type Decided = { ok: true; relabelled: number } | { ok: false; status: 400 | 404 | 409; error: string };

/** The overseer's decision on a label: approve a provisional one, or reject one and fold its uses. */
export function decideLabel(deps: LabelDeps, d: LabelDecision): Decided {
  const label = deps.store.labels.get(d.question, d.name);
  if (label === null) return { ok: false, status: 404, error: `no ${QUESTION_NAME[d.question]} label "${d.name}"` };
  if (d.decision === 'approve') {
    if (label.status !== 'provisional')
      return { ok: false, status: 409, error: `"${d.name}" is ${label.status}, not provisional` };
    deps.store.labels.approve(d.question, d.name);
    return { ok: true, relabelled: 0 };
  }
  if (label.status !== 'provisional' && label.status !== 'approved')
    return { ok: false, status: 409, error: `"${d.name}" is ${label.status}` };
  const into = d.into.toLowerCase();
  const folds = labelList(deps, d.question).filter((l) => l.status !== 'provisional' && l.name !== d.name);
  if (!folds.some((l) => l.name === into))
    return { ok: false, status: 400, error: `"${into}" is not a label "${d.name}" can fold into` };
  return { ok: true, relabelled: deps.store.labels.reject(d.question, d.name, into) };
}
