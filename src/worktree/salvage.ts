import { basename } from 'node:path';
import { runGit } from '../git/gitCli.js';
import { shortBranch, type Blocked, type SlotReading, type WorktreeEntry } from './slots.js';

// → docs/spec/worktrees.md#exhaustion, docs/spec/supervisor.md#the-wake

const SALVAGE_REFS = 'refs/lubbdubb/salvage';

async function stashTip(repoRoot: string): Promise<string | null> {
  try {
    const { stdout } = await runGit(repoRoot, ['rev-parse', '--verify', '--quiet', 'refs/stash']);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

/** Stashes a slot's uncommitted work onto its own salvage ref, and answers the ref, or null where nothing was left to save. */
export async function stashToSalvage(repoRoot: string, dir: string): Promise<string | null> {
  const before = await stashTip(repoRoot);
  await runGit(dir, ['add', '--update']);
  await runGit(dir, ['stash', 'push', '--include-untracked', '--message', `lubbdubb: reclaimed ${basename(dir)}`]);
  const tip = await stashTip(repoRoot);
  if (tip === null || tip === before) return null;
  const ref = `${SALVAGE_REFS}/${basename(dir)}/${tip.slice(0, 12)}`;
  await runGit(repoRoot, ['update-ref', ref, tip]);
  if ((await stashTip(repoRoot)) === tip) await runGit(repoRoot, ['stash', 'drop']);
  return ref;
}

type Standing = 'own' | 'warm' | 'spare' | 'evictable' | Blocked;

function stateOf(standing: Standing): string {
  if (standing === 'spare') return 'free';
  if (typeof standing === 'string') return 'idle: a dispatch for another branch may take it';
  if (!standing.stuck) return standing.reason;
  return `${standing.reason}: a dispatch that finds no other slot stashes them to ${SALVAGE_REFS}/… and takes it`;
}

/** The pool as a dispatch for a branch in no slot would find it: a slot to add, or one it could take or salvage. */
export function slotReading(standings: { slot: WorktreeEntry; standing: Standing }[], room: boolean): SlotReading {
  return {
    free: room || standings.some(({ standing }) => typeof standing === 'string' || standing.stuck),
    slots: standings.map(({ slot, standing }) => ({
      name: basename(slot.path),
      branch: shortBranch(slot.branch),
      state: stateOf(standing),
    })),
  };
}
