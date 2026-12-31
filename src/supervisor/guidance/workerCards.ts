import { raiseBlock, releaseInstruction } from '../../escalation/blocked.js';
import type { Escalation, FeatureQuestion } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';

// → docs/spec/guidance.md#an-agents-question, docs/spec/guidance.md#a-block

export type SettleDeps = Pick<SupervisorDeps, 'store' | 'agents' | 'escalations' | 'triggerCycle'>;

/** Gives the answer to whoever waits on it: typed to the agent, or a blocked goal released to the next one. */
export function deliverAnswer(
  deps: SettleDeps,
  question: FeatureQuestion,
  answer: string,
  from: { name: string; basis: string } | null,
): void {
  const { worker } = question;
  const ifWrong =
    'This is not the operator’s word. Where what you find in the ticket or the code contradicts it, ask again and say so.';
  const text = from === null ? answer : [`From ${from.name}:`, answer, from.basis, ifWrong].join('\n\n');
  if (worker === null || !deps.store.features.closeWorker(question.id, text)) return;
  if (worker.kind === 'ask') {
    if (deps.agents.isLive(worker.agentId)) deps.agents.respond(worker.agentId, text);
    return;
  }
  deps.store.instructions.addIssueInstruction({
    originRef: worker.block.originRef,
    text: releaseInstruction(worker.block, text),
    ...(from === null ? {} : { by: from.name }),
  });
  deps.triggerCycle();
}

/** The agent's own card, as it would have been raised, with what each supervisor it passed knew. */
export function raiseWorkerCard(
  deps: Pick<SettleDeps, 'store' | 'escalations'>,
  question: FeatureQuestion,
  notes: readonly string[],
  module?: number,
): Escalation | null {
  const { worker } = question;
  if (worker === null || !deps.store.features.closeWorker(question.id, null)) return null;
  const passedBy = module === undefined ? {} : { module };
  if (worker.kind === 'block') return raiseBlock(deps, worker.block, worker.taskId, { notes, context: passedBy });
  return deps.escalations.create({
    type: worker.type,
    prompt: [question.prompt, ...notes].join('\n\n'),
    context: { ...worker.context, ...passedBy },
    agentId: worker.agentId,
    taskId: worker.taskId,
  });
}
