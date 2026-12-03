import type { EnvironmentHead, EnvironmentProber } from './prober.js';

// → docs/spec/24-environments.md

export class FakeEnvironmentProber implements EnvironmentProber {
  readonly asked: string[] = [];

  constructor(
    private readonly heads: Record<string, string[]> = {},
    private readonly releases: Record<string, string> = {},
  ) {}

  /** Moves an environment, as a deploy would. */
  deploy(environment: string, commits: string[], release?: string): this {
    this.heads[environment] = commits;
    if (release === undefined) delete this.releases[environment];
    else this.releases[environment] = release;
    return this;
  }

  at(environment: string, _command: string): Promise<EnvironmentHead> {
    this.asked.push(environment);
    const commits = this.heads[environment];
    if (commits === undefined) return Promise.resolve({ commits: null, detail: 'unscripted' });
    const release = this.releases[environment];
    return Promise.resolve(release === undefined ? { commits, detail: null } : { commits, detail: null, release });
  }
}
