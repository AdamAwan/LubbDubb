import type { Store } from '../store/store.js';
import type { PortLister } from './ports.js';

// → docs/spec/37-the-local-queue.md#a-stack-nobody-owns

/** The ports processes started in `dir` listen on; null when the harness cannot tell. */
export function heldPorts(ports: PortLister | undefined, dir: string): Promise<number[] | null> {
  return ports === undefined ? Promise.resolve(null) : ports.listening({ pid: null, dir });
}

/** The v1 local run's live row, or else processes started in its checkout that no run owns. */
export async function localRunHolder(
  store: Store,
  ports: PortLister | undefined,
  dir: string | null,
): Promise<string | null> {
  const live = store.localRuns.liveLocalRun();
  if (live !== null) return `the local run of ${live.originRef} on \`${live.ref}\` (${live.status}), in ${live.dir}`;
  const held = dir === null ? null : await heldPorts(ports, dir);
  if (dir === null || held === null || held.length === 0) return null;
  return `processes started in the local-run checkout ${dir}, listening on ${held.join(', ')}, that no run owns`;
}

/** What the operator is told when a stack outlives the stop meant to take it down. */
export function stillUp(dir: string, ports: readonly number[], why: string, outcome: string): string {
  return (
    `A stack no run owns still holds the environment: processes started in ${dir} listen on ` +
    `${ports.join(', ')} after ${why}. ${outcome}. Stop it from the Local page, or by hand.`
  );
}
