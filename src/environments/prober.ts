import { exec } from 'node:child_process';
import { firstLine } from '../primitives.js';

// → docs/spec/24-environments.md

export interface EnvironmentHead {
  commits: string[] | null;
  detail: string | null;
  /** The release these commits went out as, where the prober can name one. → docs/spec/18-releases.md */
  release?: string;
}

export interface EnvironmentProber {
  at(environment: string, command: string): Promise<EnvironmentHead>;
}

/** How long a reading may take before it answers nothing: a command's kill, an extension slot's timeout. */
export const READING_TIMEOUT_MS = 30_000;

const DEFAULT_TIMEOUT_MS = READING_TIMEOUT_MS;

export class CommandEnvironmentProber implements EnvironmentProber {
  constructor(
    private readonly repoRoot: string,
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
  ) {}

  at(environment: string, command: string): Promise<EnvironmentHead> {
    return new Promise((resolve) => {
      exec(
        command,
        {
          cwd: this.repoRoot,
          timeout: this.timeoutMs,
          windowsHide: true,
          env: { ...process.env, LUBBDUBB_ENVIRONMENT: environment },
        },
        (err, stdout, stderr) => {
          if (err !== null) return resolve(failure(err as ExecFailure, stderr));
          const commits = stdout.split(/\s+/).filter((t) => t !== '');
          if (commits.length === 0)
            return resolve({ commits: null, detail: 'the probe named no commit — it exited 0 and printed nothing' });
          resolve({ commits, detail: null });
        },
      );
    });
  }
}

interface ExecFailure extends Error {
  code?: number | string;
  killed?: boolean;
  signal?: NodeJS.Signals | null;
}

function failure(err: ExecFailure, stderr: string): EnvironmentHead {
  if (err.killed === true || (err.signal !== null && err.signal !== undefined))
    return { commits: null, detail: `probe killed after ${err.signal ?? 'timeout'}` };
  const why = firstLine(stderr);
  return { commits: null, detail: `exit ${String(err.code ?? 'unknown')}: ${why ?? err.message}` };
}
