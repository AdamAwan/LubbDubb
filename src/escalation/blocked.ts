import type { Escalation, EscalationContext, GoalBlock } from '../types.js';
import type { Store } from '../store/store.js';
import type { AgentManager } from '../agents/agentManager.js';
import { dismissalOf } from './context.js';
import type { EscalationInbox } from './escalationInbox.js';

// → docs/spec/issue-pickup.md#blocked-parks-the-goal-for-you

export function blockOf(escalation: Escalation): GoalBlock | null {
  const block = escalation.context.blocked;
  if (typeof block !== 'object' || block === null) return null;
  if (typeof block.originRef !== 'string' || typeof block.reason !== 'string') return null;
  return block;
}

export function joinBlocks(standing: GoalBlock, next: GoalBlock): GoalBlock {
  return {
    originRef: standing.originRef,
    reason: `${standing.reason}\n\nA later agent concluded blocked too:\n\n${next.reason}`,
    note: `${standing.note}\n\nThe later agent got as far as:\n\n${next.note}`,
    agentId: next.agentId,
  };
}

function settledByHarness(escalation: Escalation): boolean {
  return dismissalOf(escalation.context)?.by === 'harness';
}

/** The goals a block parks: on the operator's card, or still with a supervisor. */
export function blockedGoals(
  escalations: readonly Escalation[],
  withSupervisor: readonly GoalBlock[] = [],
): ReadonlyMap<string, GoalBlock> {
  const out = new Map<string, GoalBlock>(withSupervisor.map((block) => [block.originRef, block]));
  for (const escalation of escalations) {
    if (escalation.status !== 'open') continue;
    const block = blockOf(escalation);
    if (block !== null && !out.has(block.originRef)) out.set(block.originRef, block);
  }
  return out;
}

function blockPrompt(block: GoalBlock): string {
  return (
    `${block.originRef} is on hold — release it when you're ready.\n\n` +
    `An agent concluded it blocked: something that is not this goal kept it from finishing. In its words:` +
    `\n\n> ${quoted(block.reason)}\n\nWhat it got as far as:\n\n> ` +
    `${quoted(block.note)}\n\nNothing is dispatched for the goal until you release it. Answer to release it ` +
    `back to pickup: what you write goes to the next agent as an instruction, beside the reason above. ` +
    `Dismissing releases it too, with the reason alone.`
  );
}

export function blocksWithSupervisor(store: Pick<Store, 'features'>): GoalBlock[] {
  return store.features
    .openWorkerQuestions()
    .flatMap((q) => (q.worker?.kind === 'block' ? [{ ...q.worker.block, withSupervisor: true }] : []));
}

/** The tasks whose agent waits on a supervisor's answer, not the operator's. */
export function tasksWithSupervisor(store: Pick<Store, 'features'>): ReadonlySet<string> {
  return new Set(
    store.features.openWorkerQuestions().flatMap((q) => (q.worker?.kind === 'ask' ? [q.worker.taskId] : [])),
  );
}

/** What of the fleet's work waits on a person or a supervisor, as a goal's pickup reads it. */
export function standingWaits(
  store: Pick<Store, 'features'>,
  escalations: readonly Escalation[],
): { goalBlocks: ReadonlyMap<string, GoalBlock>; tasksWithSupervisor: ReadonlySet<string> } {
  return {
    goalBlocks: blockedGoals(escalations, blocksWithSupervisor(store)),
    tasksWithSupervisor: tasksWithSupervisor(store),
  };
}

export function releaseInstruction(block: GoalBlock, response: string | null): string {
  const answer = response?.trim() ?? '';
  return (
    `I released this goal. The agent before you concluded it blocked, saying:\n\n${block.reason}\n\n` +
    `Check whether that still stands before you start, and if it does, conclude blocked again rather than ` +
    `working around it.` +
    (answer === '' ? '' : `\n\n${answer}`)
  );
}

function quoted(text: string): string {
  return text.replace(/\n/g, '\n> ');
}

/** Puts a block to the operator, joined to the one already on their card for the goal. */
export function raiseBlock(
  deps: { store: Store; escalations: EscalationInbox },
  block: GoalBlock,
  taskId: string,
  passed: { notes: readonly string[]; context: Partial<EscalationContext> } = { notes: [], context: {} },
): Escalation {
  const { store, escalations } = deps;
  const notes = (standing?: Escalation): string[] => [
    ...((standing?.context.supervisorNotes ?? []) as string[]),
    ...passed.notes,
  ];
  const said = (all: readonly string[]): string => all.map((note) => `\n\n${note}`).join('');
  for (const standing of store.escalations.listOpenEscalations()) {
    const prior = blockOf(standing);
    if (prior?.originRef !== block.originRef) continue;
    const joined = joinBlocks(prior, block);
    return escalations.restate(standing.id, blockPrompt(joined) + said(notes(standing)), {
      ...standing.context,
      ...passed.context,
      supervisorNotes: notes(standing),
      blocked: joined,
    });
  }
  return escalations.create({
    type: 'resolve_ambiguity',
    prompt: blockPrompt(block) + said(notes()),
    context: {
      taskTitle: store.tasks.getTask(taskId)?.title,
      originRef: block.originRef,
      ...passed.context,
      supervisorNotes: notes(),
      blocked: block,
    },
    taskId,
  });
}

export function wireBlocks(
  store: Store,
  agents: AgentManager,
  escalations: EscalationInbox,
  supervisors: { takeBlock(block: GoalBlock, taskId: string): boolean },
): void {
  agents.on('blocked', ({ taskId, block }) => {
    if (!supervisors.takeBlock(block, taskId)) raiseBlock({ store, escalations }, block, taskId);
  });
  const release = (escalation: Escalation): void => {
    const block = blockOf(escalation);
    if (block === null || settledByHarness(escalation)) return;
    store.instructions.addIssueInstruction({
      originRef: block.originRef,
      text: releaseInstruction(block, escalation.response),
    });
  };
  escalations.on('answered', ({ escalation }: { escalation: Escalation }) => release(escalation));
  escalations.on('dismissed', (escalation: Escalation) => release(escalation));
}
