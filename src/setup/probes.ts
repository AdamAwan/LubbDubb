import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { promisify } from 'node:util';
import { isBareCommandName, resolveExecutable } from '../agents/resolveCommand.js';
import { runGit } from '../git/gitCli.js';
import { azCliAccessToken } from '../integrations/azure/azureAuth.js';
import { OctokitGitHubApi } from '../integrations/github/octokitGitHubApi.js';
import { installRoot } from '../selfUpdate/buildStanding.js';
import { firstLine } from '../primitives.js';
import type { RemoteTarget } from './remote.js';

// → docs/spec/30-setup-health.md

const run = promisify(execFile);

/**
 * The four ways asking an agent binary for its version can go, each carrying what
 * `agentCheck` (`src/setup/agentCheck.ts`) needs to word it — never a flattened `null`.
 * `bare` is whether `claudeCommand` was a name searched on `PATH` rather than a path, which
 * decides whether the fix offered is an npm install or a pointer at Config.
 */
export type AgentVersionProbe =
  | { kind: 'ok'; version: string }
  | { kind: 'not-found'; bare: boolean }
  | { kind: 'timed-out'; afterMs: number }
  | { kind: 'failed'; detail: string };

/**
 * The small, slow facts Setup needs that nothing else in the harness reads.
 *
 * Every one of them is a *probe* rather than a lookup: it shells out, touches the
 * filesystem or reads the process environment, and can answer "I could not tell".
 * They live behind this interface so the whole surface is testable without a git
 * repository, a `claude` binary or an operator's environment — which is the same
 * seam rule the provider APIs are behind, for the same reason.
 *
 * @public injected into `buildSetupReading` and `resolveFromRepo` (see
 * `src/server/routes/setup.ts`); the fake lives in `test/support/fakeProbes.ts`.
 */
export interface SetupProbes {
  originUrl(repoRoot: string): Promise<string | null>;
  isRepo(repoRoot: string): Promise<boolean>;
  gitEmail(repoRoot: string): Promise<string | null>;
  commitFor(repoRoot: string, ref: string): Promise<string | null>;
  remoteHead(repoRoot: string): Promise<string | null>;
  agentVersion(command: string): Promise<AgentVersionProbe>;
  viewerLogin(target: RemoteTarget, token: string): Promise<string | null>;
  installRoot(): string | null;
  azSignedIn(): Promise<boolean>;
  env(name: string): string | undefined;
}

export class RealSetupProbes implements SetupProbes {
  private readonly logins = new Map<string, string>();

  private azOkAtMs: number | null = null;
  private static readonly AZ_TTL_MS = 5 * 60 * 1000;
  private static readonly AGENT_VERSION_TIMEOUT_MS = 20_000;

  constructor(private readonly opts: { agentVersionTimeoutMs?: number } = {}) {}

  async originUrl(repoRoot: string): Promise<string | null> {
    try {
      const { stdout } = await runGit(repoRoot, ['remote', 'get-url', 'origin']);
      return stdout.trim() || null;
    } catch {
      return null;
    }
  }

  async isRepo(repoRoot: string): Promise<boolean> {
    if (!existsSync(repoRoot)) return false;
    try {
      if (!statSync(repoRoot).isDirectory()) return false;
      const { stdout } = await runGit(repoRoot, ['rev-parse', '--is-inside-work-tree']);
      return stdout.trim() === 'true';
    } catch {
      return false;
    }
  }

  async gitEmail(repoRoot: string): Promise<string | null> {
    try {
      const { stdout } = await runGit(repoRoot, ['config', '--get', 'user.email']);
      return stdout.trim() || null;
    } catch {
      return null;
    }
  }

  async commitFor(repoRoot: string, ref: string): Promise<string | null> {
    for (const candidate of [`refs/remotes/origin/${ref}`, `refs/heads/${ref}`]) {
      try {
        const { stdout } = await runGit(repoRoot, ['rev-parse', '--verify', '--quiet', candidate], {
          noLazyFetch: true,
        });
        if (stdout.trim()) return stdout.trim();
      } catch {
        /* names nothing — try the next */
      }
    }
    return null;
  }

  async remoteHead(repoRoot: string): Promise<string | null> {
    try {
      const { stdout } = await runGit(repoRoot, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
      const ref = stdout.trim();
      return ref.startsWith('origin/') ? ref.slice('origin/'.length) : null;
    } catch {
      return null;
    }
  }

  async agentVersion(command: string): Promise<AgentVersionProbe> {
    let resolved: string;
    try {
      resolved = resolveExecutable(command);
    } catch {
      return { kind: 'not-found', bare: isBareCommandName(command) };
    }
    const timeout = this.opts.agentVersionTimeoutMs ?? RealSetupProbes.AGENT_VERSION_TIMEOUT_MS;
    try {
      const { stdout } = await run(resolved, ['--version'], { timeout });
      const version = stdout.trim();
      return version ? { kind: 'ok', version } : { kind: 'failed', detail: 'printed no version' };
    } catch (err) {
      const e = err as NodeJS.ErrnoException & { killed?: boolean; code?: number | string; stderr?: string };
      if (e.killed) return { kind: 'timed-out', afterMs: timeout };
      const line = e.stderr === undefined ? null : firstLine(e.stderr);
      return { kind: 'failed', detail: line ? `exit ${e.code} — ${line}` : e.message };
    }
  }

  async viewerLogin(target: RemoteTarget, token: string): Promise<string | null> {
    if (target.provider !== 'github') return null;
    const key = `${token}\u0000${target.parts.join('/')}`;
    const known = this.logins.get(key);
    if (known !== undefined) return known;
    try {
      const api = OctokitGitHubApi.fromToken(token, target.parts[0]!, target.parts[1]!);
      const login = (await api.viewerLogin()) || null;
      if (login !== null) this.logins.set(key, login);
      return login;
    } catch {
      return null;
    }
  }

  installRoot(): string | null {
    return installRoot();
  }

  async azSignedIn(): Promise<boolean> {
    if (this.azOkAtMs !== null && Date.now() - this.azOkAtMs < RealSetupProbes.AZ_TTL_MS) return true;
    try {
      const ok = (await azCliAccessToken()).length > 0;
      if (ok) this.azOkAtMs = Date.now();
      return ok;
    } catch {
      this.azOkAtMs = null;
      return false;
    }
  }

  env(name: string): string | undefined {
    return process.env[name];
  }
}
