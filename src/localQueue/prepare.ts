import { fetchRemote, resolveCommit, runGit } from '../git/gitCli.js';
import { failure } from '../primitives.js';

// → docs/spec/37-the-local-queue.md#up-to-date

export type Prepared =
  { ok: true; commit: string; head: string; integration: string } | { ok: false; conflict: boolean; error: string };

export type Prepare = (ref: string) => Promise<Prepared>;

const IDENTITY = ['-c', 'user.name=LubbDubb', '-c', 'user.email=lubbdubb@localhost'];

/**
 * The commit a run tests: `ref`'s head, with the integration tip merged in when it is not already.
 * The merge is a commit object on no ref, made with `merge-tree`, so no checkout moves and nothing is pushed.
 */
export function gitPrepare(repoRoot: string, integrationBranch: string): Prepare {
  return async (ref) => {
    try {
      await fetchRemote(repoRoot);
      const head = await resolveCommit(repoRoot, ref);
      if (head === null) return { ok: false, conflict: false, error: `${ref} names no commit` };
      const integration = await resolveCommit(repoRoot, integrationBranch);
      if (integration === null) return { ok: false, conflict: false, error: `${integrationBranch} names no commit` };
      if (await contains(repoRoot, head, integration)) return { ok: true, commit: head, head, integration };
      let tree: string;
      try {
        tree = (await runGit(repoRoot, ['merge-tree', '--write-tree', head, integration])).stdout
          .split('\n')[0]!
          .trim();
      } catch (err) {
        if ((err as { code?: unknown }).code === 1)
          return { ok: false, conflict: true, error: `${ref} does not merge cleanly with ${integrationBranch}` };
        throw err;
      }
      const message = `LubbDubb local run: ${ref} with ${integrationBranch} merged in`;
      const { stdout } = await runGit(repoRoot, [
        ...IDENTITY,
        'commit-tree',
        tree,
        '-p',
        head,
        '-p',
        integration,
        '-m',
        message,
      ]);
      return { ok: true, commit: stdout.trim(), head, integration };
    } catch (err) {
      return { ok: false, conflict: false, error: failure(err) };
    }
  };
}

async function contains(repoRoot: string, head: string, integration: string): Promise<boolean> {
  try {
    await runGit(repoRoot, ['merge-base', '--is-ancestor', integration, head]);
    return true;
  } catch (err) {
    if ((err as { code?: unknown }).code === 1) return false;
    throw err;
  }
}
