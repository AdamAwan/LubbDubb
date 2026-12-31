import { recordStepIn } from '../stepIns/record.js';
import { oneLine } from '../../asks/lines.js';
import { recordGap, type GapLabel } from '../../insights/labels.js';
import { issueOriginRef } from '../../issueOrigins.js';
import type { Escalation, FeatureQuestion, ModuleQuestion, SupervisorEvent } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import { askedName, briefOf, forwardQuestion } from '../feature/features.js';
import { deliverAnswer, raiseWorkerCard } from '../guidance/workerCards.js';
import { liveModuleOf, moduleFor } from './modules.js';

// → docs/spec/module-supervisor.md#questions

type QuestionDeps = Pick<SupervisorDeps, 'store' | 'config' | 'feed' | 'escalations' | 'events'>;
type AnswerDeps = QuestionDeps & Pick<SupervisorDeps, 'agents' | 'triggerCycle'>;

function moduleName(deps: Pick<SupervisorDeps, 'store'>, key: number): string {
  return moduleFor(deps, key)?.name ?? `module ${-key}`;
}

function enqueueQuestion(deps: QuestionDeps, question: ModuleQuestion, key: number): void {
  const who =
    question.goal === null ? `feature #${question.feature}` : `#${question.goal}, via feature #${question.feature},`;
  deps.events.enqueue({
    goal: key,
    kind: 'feature_question',
    summary: `${who} asks: ${oneLine(question.prompt)}`,
    payload: {
      question: question.id,
      feature: question.feature,
      ...(question.goal === null ? {} : { goal: question.goal }),
      why: question.reason,
      ...(question.note === null ? {} : { note: question.note }),
      ...briefOf(question),
    },
    dedupeKey: `module_question:${question.id}`,
  });
}

/** A goal's question its feature could not answer goes to the feature's module supervisor before the operator. */
function passQuestionUp(
  deps: QuestionDeps,
  question: FeatureQuestion,
  key: number,
  why: string,
  note: string | undefined,
  gap: GapLabel | null,
): void {
  if (!deps.store.features.settle(question.id, 'passed_up', null, null)) return;
  const asked = deps.store.modules.ask({
    module: -key,
    feature: question.feature,
    goal: question.goal,
    prompt: question.prompt,
    options: question.options,
    recommend: question.recommend,
    recommendWhy: question.recommendWhy,
    reason: question.reason,
    note: note === undefined || note.trim() === '' ? null : note.trim(),
    gap: gap === null ? null : { label: gap.label, line: gap.line, source: gap.source ?? null },
    fromQuestion: question.id,
    fromWorker: question.worker !== null,
    situation: question.situation,
    expected: question.expected,
  });
  enqueueQuestion(deps, asked, key);
  deps.feed.append({
    goal: question.goal,
    wakeId: null,
    kind: 'asked',
    text: `question passed up by ${askedName(question)} to module ${moduleName(deps, key)}: ${oneLine(question.prompt)} — ${why}`,
  });
}

/** Where a feature passes on a goal's question: to its live module supervisor if it has one, else the operator. */
export function passOnQuestion(
  deps: QuestionDeps,
  question: FeatureQuestion,
  why: string,
  note?: string,
  gap: GapLabel | null = null,
): void {
  const key = question.operatorOnly ? null : liveModuleOf(deps, question.feature);
  if (key === null) forwardQuestion(deps, question, why, note, gap);
  else passQuestionUp(deps, question, key, why, note, gap);
}

/** A feature supervisor's own question, put to its module supervisor. */
export function askModule(
  deps: QuestionDeps,
  key: number,
  feature: number,
  ask: {
    prompt: string;
    options: string[] | null;
    recommend: string | null;
    recommendWhy: string | null;
    reason: string;
    situation: string | null;
    expected: string | null;
  },
): ModuleQuestion {
  const question = deps.store.modules.ask({ module: -key, feature, goal: null, note: null, ...ask });
  enqueueQuestion(deps, question, key);
  return question;
}

/** The agent's question a module question started as, or null where a supervisor asked it. */
export function workerRoot(deps: Pick<SupervisorDeps, 'store'>, question: ModuleQuestion): FeatureQuestion | null {
  const root = question.fromQuestion === null ? null : deps.store.features.question(question.fromQuestion);
  return root?.worker ? root : null;
}

function noteLines(question: ModuleQuestion, module: string, note: string | undefined): string[] {
  const said = (who: string, text: string | null | undefined): string[] =>
    text === undefined || text === null || text.trim() === '' ? [] : [`From ${who}: ${text.trim()}`];
  return [
    ...said(`the supervisor of feature #${question.feature}`, question.note),
    ...said(`the supervisor of module ${module}`, note),
  ];
}

function cardPrompt(question: ModuleQuestion, module: string, note: string | undefined): string {
  return [question.prompt, ...noteLines(question, module, note).flatMap((line) => ['', line])].join('\n');
}

function raiseModuleCard(deps: QuestionDeps, question: ModuleQuestion, prompt: string): Escalation {
  const on = question.goal ?? question.feature;
  return deps.escalations.create({
    type: 'answer_question',
    prompt,
    context: {
      originRef: issueOriginRef('root', on),
      supervisor: { goal: on, kind: 'card' },
      ...(question.goal === null ? {} : { feature: question.feature }),
      module: -question.module,
      ...(question.options === null ? {} : { options: question.options }),
      ...(question.recommend === null ? {} : { recommend: question.recommend }),
      ...(question.recommendWhy === null ? {} : { recommendWhy: question.recommendWhy }),
      ...briefOf(question),
    },
  });
}

/**
 * Puts a module's question to the operator as a card on the goal, or on the feature where it is the feature's own,
 * and records its gap: the module's, else the one its feature passed it up with.
 */
export function forwardModuleQuestion(
  deps: QuestionDeps,
  question: ModuleQuestion,
  why: string,
  note?: string,
  gap: GapLabel | null = null,
): boolean {
  const key = -question.module;
  const module = moduleName(deps, key);
  const on = question.goal ?? question.feature;
  const root = workerRoot(deps, question);
  const escalation =
    root === null
      ? raiseModuleCard(deps, question, cardPrompt(question, module, note))
      : raiseWorkerCard(deps, root, noteLines(question, module, note), key);
  if (escalation === null || !deps.store.modules.settle(question.id, 'forwarded', null, escalation.id)) return false;
  recordGap(
    deps.store,
    { escalationId: escalation.id, goal: on, prompt: question.prompt },
    gap ?? (question.gap === null ? null : { ...question.gap, by: `feature #${question.feature}` }),
  );
  deps.feed.append({
    goal: on,
    wakeId: null,
    kind: 'asked',
    text: `card: ${oneLine(question.prompt)} — passed on by module ${module}: ${why}`,
  });
  return true;
}

/** A feature or module turn that ended leaving a question it was woken for open passes it on, so none is lost. */
export function forwardUnhandled(deps: QuestionDeps, events: readonly SupervisorEvent[]): void {
  const why = 'its turn ended without an answer';
  for (const event of events) {
    const id = event.payload.question;
    if (typeof id !== 'number') continue;
    if (event.kind === 'goal_question') {
      const question = deps.store.features.question(id);
      if (question?.status === 'open') passOnQuestion(deps, question, why);
    } else if (event.kind === 'feature_question') {
      const question = deps.store.modules.question(id);
      if (question?.status === 'open') forwardModuleQuestion(deps, question, why);
    }
  }
}

/** Where a waiting question waits: on a feature's supervisor, or a module's. */
type WaitLevel = 'feature' | 'module';

function operatorAnswered(
  deps: QuestionDeps,
  to: number,
  summary: string,
  payload: Record<string, unknown>,
  dedupeKey: string,
): void {
  deps.events.enqueue({ goal: to, kind: 'operator_answered', summary, payload, dedupeKey });
}

/**
 * The operator answers a question still waiting on a feature or module supervisor, before it is passed on: it is
 * closed at that level, and the goal, the feature and the module it passed through each hear the answer.
 * False where it is no longer open there.
 */
export function answerWaiting(deps: AnswerDeps, key: number, id: number, answer: string): boolean {
  const level: WaitLevel = key < 0 ? 'module' : 'feature';
  const question = level === 'module' ? deps.store.modules.question(id) : deps.store.features.question(id);
  if (question === null || question.status !== 'open') return false;
  if (level === 'module' ? -(question as ModuleQuestion).module !== key : question.feature !== key) return false;
  const settled =
    level === 'module'
      ? deps.store.modules.settle(id, 'answered', answer, null)
      : deps.store.features.settle(id, 'answered', answer, null);
  if (!settled) return false;
  recordStepIn(deps.store, {
    owner: key,
    goal: question.goal,
    kind: 'answered_first',
    subject: `${level}_question:${id}`,
    asked: question.prompt,
    said: answer,
  });
  const root = level === 'module' ? workerRoot(deps, question as ModuleQuestion) : (question as FeatureQuestion);
  if (root !== null) deliverAnswer(deps, root, answer, null);
  tellAnswered(deps, { key, level, question, fromWorker: Boolean(root?.worker), answer });
  return true;
}

/** Everyone a waiting question passed through hears the operator's answer. */
function tellAnswered(
  deps: QuestionDeps,
  settled: {
    key: number;
    level: WaitLevel;
    question: FeatureQuestion | ModuleQuestion;
    fromWorker: boolean;
    answer: string;
  },
): void {
  const { key, level, question, fromWorker, answer } = settled;
  const id = question.id;
  const asked = oneLine(question.prompt);
  const said = oneLine(answer);
  const payload = { kind: 'question', question: id, response: answer };
  const dedupe = `${level}_question:${id}:operator`;
  if (question.goal !== null) {
    operatorAnswered(
      deps,
      question.goal,
      `${fromWorker ? 'your agent’s' : 'your'} question "${asked}" answered by the operator: ${said}`,
      payload,
      `${dedupe}:goal`,
    );
    deps.feed.append({
      goal: question.goal,
      wakeId: null,
      kind: 'decided',
      text: `question answered by the operator while it waited on ${level === 'module' ? `module ${moduleName(deps, key)}` : askedName({ feature: question.feature, goal: question.goal })}: ${said}`,
    });
  }
  const whose = question.goal === null ? 'your' : `#${question.goal}'s`;
  if (question.feature !== question.goal)
    operatorAnswered(
      deps,
      question.feature,
      `${whose} question "${asked}" answered by the operator: ${said}`,
      { ...payload, goal: question.goal },
      `${dedupe}:feature`,
    );
  if (level === 'module')
    operatorAnswered(
      deps,
      key,
      `${question.goal === null ? `feature #${question.feature}'s` : `#${question.goal}'s`} question "${asked}" answered by the operator: ${said}`,
      { ...payload, goal: question.goal, feature: question.feature },
      `${dedupe}:module`,
    );
}
