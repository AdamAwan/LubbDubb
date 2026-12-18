import { runGit } from '../git/gitCli.js';

// → docs/spec/worktrees.md#a-branch-name-git-cannot-create

/** A branch that stops `name` being created: one it would sit inside, or one that would sit inside it. */
export async function clashingBranch(repoRoot: string, name: string): Promise<string | null> {
  const top = name.split('/')[0] ?? name;
  const { stdout } = await runGit(repoRoot, ['for-each-ref', '--format=%(refname)', `refs/heads/${top}`]);
  const branches = stdout
    .split('\n')
    .filter((line) => line.startsWith('refs/heads/'))
    .map((line) => line.slice('refs/heads/'.length));
  if (branches.includes(name)) return null;
  return branches.find((b) => name.startsWith(`${b}/`) || b.startsWith(`${name}/`)) ?? null;
}
