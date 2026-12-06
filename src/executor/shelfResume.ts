import { mkdirSync } from 'node:fs';
import type { AgentManager } from '../agents/agentManager.js';
import type { ValidatedAction } from '../dispatcher/actions.js';
import type { Store } from '../store/store.js';
import type { Shelf, Task } from '../types.js';
import type { DispatchAction } from './dispatchBriefing.js';
import { quote } from '../escalation/questionnaire.js';
import type { RecordOutcome } from './proposalActs.js';

// → docs/spec/15-shelving.md#resuming

interface ResumeDeps {
  store: Store;
  agents: Pick<AgentManager, 'spawn'>;
  admission: () => { outcome: 'skipped' | 'deferred'; detail: string } | null;
  workingDirectory: (action: ValidatedAction & { type: 'dispatch_code_agent' }) => Promise<string>;
  abandon: (task: Task) => void;
}

interface ResumeRun {
  live: { count: number };
  record: RecordOutcome;
}

/** An open shelf holds its origin against every dispatch but its own resume. */
export function shelfHold(store: Store, action: DispatchAction): { outcome: 'deferred'; detail: string } | null {
  const origin = action.originRef;
  const onOrigin = origin ? store.shelves.openForOrigin(origin) : null;
  if (onOrigin && onOrigin.id !== action.shelf?.id)
    return {
      outcome: 'deferred',
      detail: `Deferred: ${origin} is shelved (${onOrigin.id}) until the operator answers its worker, which then resumes it.`,
    };
  return null;
}

/** An open shelf holds its branch, and so its worktree, against every other dispatch. */
export function shelfOnBranch(
  store: Store,
  branch: string,
  own: string | null,
): { outcome: 'deferred'; detail: string } | null {
  const shelved = store.shelves.openOnBranch(branch);
  if (shelved === null || shelved.id === own) return null;
  return {
    outcome: 'deferred',
    detail: `Deferred: branch ${branch} is held by a shelved worker (${shelved.id}) until it is answered and resumes.`,
  };
}

/** Why an answered shelf cannot resume now, or the task it resumes. */
function resumable(store: Store, shelfId: string): { shelf: Shelf; previous: Task } | { skip: string } {
  const shelf = store.shelves.get(shelfId);
  if (shelf?.status !== 'answered')
    return { skip: `Skipped: shelf ${shelfId} is ${shelf?.status ?? 'gone'}, so there is nothing to resume.` };
  const previous = store.tasks.getTask(shelf.taskId);
  if (previous === null || store.tasks.findActiveTaskByOrigin(shelf.originRef)) {
    store.shelves.drop(shelf.id);
    return { skip: `Skipped: ${shelf.originRef} has no task to resume, or is already in flight.` };
  }
  return { shelf, previous };
}

function resumedTask(store: Store, shelf: Shelf, previous: Task, reason: string, warm: boolean): Task {
  return store.tasks.createTask({
    kind: previous.kind,
    title: previous.title,
    prompt: shelfResumePrompt(shelf, previous, warm),
    originRef: previous.originRef,
    originTitle: previous.originTitle,
    originSummary: previous.originSummary,
    dispatchReason: reason,
    rule: previous.rule ?? null,
    branch: previous.branch,
    ciChecks: previous.ciChecks ?? null,
    mcpServers: previous.mcpServers ?? null,
    model: previous.model ?? null,
    effort: previous.effort ?? null,
    permissionMode: previous.permissionMode ?? null,
    permissionAutoApprove: previous.permissionAutoApprove ?? null,
    profile: previous.profile ?? null,
    profileSource: previous.profileSource ?? null,
  });
}

/** Starts an answered shelf's worker again, in its own conversation where its worktree is where it left it. */
export async function resumeShelved(
  deps: ResumeDeps,
  action: DispatchAction,
  shelfId: string,
  run: ResumeRun,
): Promise<void> {
  const { store } = deps;
  const found = resumable(store, shelfId);
  if ('skip' in found) {
    run.record('skipped', found.skip);
    return;
  }
  const refusal = deps.admission();
  if (refusal) {
    run.record(refusal.outcome, refusal.detail);
    return;
  }
  const { shelf, previous } = found;
  let cwd: string;
  try {
    cwd = action.type === 'dispatch_code_agent' ? await deps.workingDirectory(action) : shelf.cwd;
    if (action.type !== 'dispatch_code_agent') mkdirSync(cwd, { recursive: true });
  } catch (err) {
    run.record(
      'deferred',
      `Deferred: no working directory for shelved worker ${shelf.agentId} yet: ${(err as Error).message}`,
    );
    return;
  }
  let task: Task | null = null;
  try {
    const inherit = cwd === shelf.cwd ? shelf.sessionId : null;
    task = resumedTask(store, shelf, previous, action.reason, inherit !== null);
    const agent = deps.agents.spawn(task, cwd, inherit);
    run.live.count += 1;
    store.shelves.resumed(shelf.id, task.id);
    const how = inherit !== null && agent.sessionId === inherit ? 'in its own conversation' : 'cold';
    run.record('executed', `Resumed shelved worker ${shelf.agentId} as task ${task.id} in ${cwd}, ${how}.`, task.id);
  } catch (err) {
    if (task !== null) deps.abandon(task);
    store.shelves.drop(shelf.id);
    run.record('rejected', `Failed to resume shelved worker ${shelf.agentId}: ${(err as Error).message}`);
  }
}

/** The message a resumed worker is sent: its own question and the operator's answer, and its task again when it starts cold. */
function shelfResumePrompt(shelf: Shelf, previous: Task, warm: boolean): string {
  const answer = shelf.answer ?? '';
  const head =
    '## Your question was answered\n\n' +
    'While you waited for an answer, your supervisor stopped you so your slot could go to other work. ' +
    'The operator has answered now, and you have been started again on the same branch.\n\n' +
    `You asked:\n\n${quote(shelf.question)}\n\nThe answer:\n\n${quote(answer)}`;
  if (warm)
    return (
      `${head}\n\nCarry on from where you stopped. Anything you had not committed is still in the worktree, but ` +
      'read a file back before you build on it: the branch may have moved while you were away.'
    );
  return (
    `${head}\n\nYou are starting in a fresh checkout of the branch, so anything the earlier run left uncommitted ` +
    'is not here: read the branch back before you build on it.\n\n' +
    `## Your task, as you were first given it\n\n${previous.prompt}`
  );
}
