import type { AppState } from '../../../web/src/types.js';
import { buildFixtureState } from '../cockpitFixtures.js';

const REPO = 'https://github.com/example/inkwell-books';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export function at(now: number, agoMs: number): string {
  return new Date(now - agoMs).toISOString();
}

export function fixtureWorld(): AppState {
  return buildFixtureState();
}

function urlOf(ref: string): string | null {
  const issue = /^issue:(\d+)/.exec(ref);
  if (issue) return `${REPO}/issues/${issue[1]}`;
  const pr = /^pr:(\d+)/.exec(ref);
  if (pr) return `${REPO}/pull/${pr[1]}`;
  return null;
}

export function refUrlsFor(refs: readonly (string | null)[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const ref of refs) {
    if (ref === null || ref in out) continue;
    const url = urlOf(ref);
    if (url !== null) out[ref] = url;
  }
  return out;
}
