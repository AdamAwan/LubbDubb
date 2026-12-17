import type { Autonomy } from '../autonomy/autonomy.js';
import type { ValidatedAction } from '../dispatcher/actions.js';
import type { Store } from '../store/store.js';

// → docs/spec/execution.md#3-either-a-standing-authority-or-an-ask

export interface StandingDeps {
  store: Store;
  autoSendReplies?: () => boolean;
  /** The sign-off switches, built with the supervisor after the executor; absent, every merge asks. */
  autonomy?: () => Pick<Autonomy, 'mergeLetGo' | 'recordPass'>;
}

interface StandingAuthority {
  note: string;
  by: 'stack_landing' | 'auto_send' | 'autonomy';
  /** Records what a switch let through, once its proposal is settled. */
  recordPass?: () => void;
}

/** What lets this act through without asking, given in advance, or null: it asks. */
export async function standingAuthority(
  deps: StandingDeps,
  action: ValidatedAction & { type: 'reply_on_pr' | 'merge_pr' },
  ref: string,
): Promise<StandingAuthority | null> {
  if (action.type === 'reply_on_pr')
    return deps.autoSendReplies?.()
      ? { note: 'you set "sendPrRepliesWithoutApproval", which sends a drafted reply without asking', by: 'auto_send' }
      : null;
  const landing = deps.store.landings.standingLandingForPr(action.prNumber);
  if (landing)
    return {
      note: `you authorized landing ${landing.ref} (${landing.rungs.length} pull requests) on ${landing.createdAt}`,
      by: 'stack_landing',
    };
  const autonomy = deps.autonomy?.();
  const letGo = autonomy === undefined ? null : await autonomy.mergeLetGo(action.prNumber);
  if (autonomy === undefined || letGo === null) return null;
  const pass = { kind: letGo.kind, signOff: 'merge' as const, goal: letGo.goal, ref, note: letGo.note };
  return { note: letGo.note, by: 'autonomy', recordPass: () => autonomy.recordPass(pass) };
}
