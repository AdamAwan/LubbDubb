import type { Listener, ListenMemory } from './listener.js';
import type { ListenPolicy } from './policy.js';
import { prOnYouReasons } from './prsOnYou.js';
import type { AutoSendWhy } from '../types.js';
import type { OpenPullRequest } from '../wire.js';

// → docs/spec/44-needs-you.md#sending-by-itself

function ciAllGreen(pr: OpenPullRequest): boolean {
  if (pr.ciStatus !== 'passing' || pr.ciChecksWithheld === true) return false;
  return (pr.ciChecks ?? []).every((check) => check.status === 'passing');
}

/** Why the pull request would be sent by itself, or null when it would not be. */
export function autoSendWhy(pr: OpenPullRequest): AutoSendWhy | null {
  if (!ciAllGreen(pr)) return null;
  const reasons = prOnYouReasons(pr);
  if (reasons.includes('review')) return 'review';
  if (reasons.includes('call') || reasons.includes('assign')) return 'ready';
  const yoursIdle = pr.viewerAuthored === true && pr.attention.status !== 'harness' && pr.attention.status !== 'done';
  return yoursIdle ? 'ready' : null;
}

/** What auto-send keeps across a restart. → docs/spec/11-needs-you.md#the-listen-loop-across-a-restart */
export interface AutoSendMemo {
  primed: boolean;
  seen: [number, AutoSendWhy[]][];
}

const WHYS: readonly unknown[] = ['review', 'ready'] satisfies AutoSendWhy[];

/** A stored memo read back, keeping only the entries that still parse. */
export function readAutoSendMemo(value: unknown): AutoSendMemo | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as { primed?: unknown; seen?: unknown };
  if (typeof v.primed !== 'boolean' || !Array.isArray(v.seen)) return null;
  const seen = v.seen.filter(
    (e): e is [number, AutoSendWhy[]] =>
      Array.isArray(e) && typeof e[0] === 'number' && Array.isArray(e[1]) && e[1].every((w) => WHYS.includes(w)),
  );
  return { primed: v.primed, seen };
}

export class AutoSend {
  private seen = new Map<number, Set<AutoSendWhy>>();
  private primed = false;
  private lastSaved = '';

  constructor(
    private readonly listener: Pick<Listener, 'send'>,
    private readonly policy: () => ListenPolicy,
    private readonly memory: ListenMemory<AutoSendMemo> | null = null,
  ) {
    const memo = memory?.load() ?? null;
    if (memo === null) return;
    this.primed = memo.primed;
    this.seen = new Map(memo.seen.map(([n, whys]) => [n, new Set(whys)]));
    this.lastSaved = JSON.stringify(memo);
  }

  /** Reads the open pull requests only while either kind of sending is on; a null read is no observation. */
  observe(openPrs: () => readonly OpenPullRequest[] | null): void {
    const policy = this.policy();
    if (!policy.autoSendReviews && !policy.autoSendReady) {
      this.seen.clear();
      this.primed = false;
      this.remember();
      return;
    }
    const prs = openPrs();
    if (prs === null) return;
    for (const pr of prs) {
      const why = autoSendWhy(pr);
      if (why === null || !(why === 'review' ? policy.autoSendReviews : policy.autoSendReady)) continue;
      const seen = this.seen.get(pr.number) ?? new Set<AutoSendWhy>();
      if (seen.has(why)) continue;
      this.seen.set(pr.number, seen.add(why));
      if (this.primed) this.listener.send({ kind: 'pr', number: pr.number, why });
    }
    const open = new Set(prs.map((pr) => pr.number));
    for (const number of this.seen.keys()) if (!open.has(number)) this.seen.delete(number);
    this.primed = true;
    this.remember();
  }

  private remember(): void {
    if (this.memory === null) return;
    const memo: AutoSendMemo = { primed: this.primed, seen: [...this.seen].map(([n, whys]) => [n, [...whys]]) };
    const kept = JSON.stringify(memo);
    if (kept === this.lastSaved) return;
    this.lastSaved = kept;
    this.memory.save(memo);
  }
}
