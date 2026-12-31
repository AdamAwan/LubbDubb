import type { Basis, FeatureQuestion, ModuleQuestion } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import { basisText } from './basis.js';
import { recordGuidance, whoSays } from './guidance.js';
import { deliverAnswer } from './workerCards.js';

// → docs/spec/guidance.md

/** Records a supervisor's answer and what it rests on, and gives it to the agent that waits on it, if one does. */
export function answerGiven(
  deps: Pick<SupervisorDeps, 'store' | 'agents' | 'escalations' | 'triggerCycle'>,
  given: {
    by: number;
    question: FeatureQuestion | ModuleQuestion;
    goal: number;
    answer: string;
    basis: Basis[];
    /** The agent's question a module question started as. */
    root?: FeatureQuestion | null;
  },
): void {
  const { by, question, goal, answer, basis } = given;
  const root = given.root ?? ('worker' in question && question.worker !== null ? question : null);
  const worker = root?.worker ?? null;
  recordGuidance(deps, {
    by,
    goal,
    kind: worker?.kind === 'block' ? 'release' : 'answer',
    asked: question.prompt,
    said: answer,
    basis,
    agentId: worker?.kind === 'ask' ? worker.agentId : null,
  });
  if (root !== null) deliverAnswer(deps, root, answer, { name: whoSays(deps, by), basis: basisText(basis) });
}
