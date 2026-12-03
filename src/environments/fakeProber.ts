import type { EnvironmentHead, EnvironmentProber } from './prober.js';

// → docs/spec/24-environments.md

export class FakeEnvironmentProber implements EnvironmentProber {
  readonly asked: string[] = [];

  private readonly releases = new Map<string, string>();

  constructor(private readonly heads: Record<string, string[]> = {}) {}

  /** Moves an environment, as a deploy would, under a release name where one is given. */
  deploy(environment: string, commits: string[], release?: string): this {
    this.heads[environment] = commits;
    if (release === undefined) this.releases.delete(environment);
    else this.releases.set(environment, release);
    return this;
  }

  at(environment: string, _command: string): Promise<EnvironmentHead> {
    this.asked.push(environment);
    const commits = this.heads[environment];
    if (commits === undefined) return Promise.resolve({ commits: null, detail: 'unscripted' });
    const release = this.releases.get(environment);
    return Promise.resolve(release === undefined ? { commits, detail: null } : { commits, detail: null, release });
  }
}
