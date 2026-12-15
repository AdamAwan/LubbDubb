import type { ProofItem, ReadRun, ScriptRead, SourceScript, StandingRead } from '../types.js';
import type { SupervisorDeps } from './deps.js';
import { isIssueKey } from './fleet.js';
import { isFeature, liveFeatureOf } from './feature/features.js';

// → docs/spec/source-reads.md#proof-plans

/** How often the harness reads a proof plan's `watch` item that names a check script. */
const PROOF_EVERY_MINUTES = 60;

type Deps = Pick<SupervisorDeps, 'store' | 'reads' | 'events' | 'now'>;

const FEATURE_READ = /^read:#?(\d+)$/;

/** The feature's standing read a `watch` item's `how` names, as `read:#<id>`; null when it names none. */
function featureReadId(how: string): number | null {
  const match = FEATURE_READ.exec(how.trim());
  return match === null ? null : Number(match[1]);
}

/** A read the harness can take as evidence: a script read of a `check` script. */
function checkSpec(deps: Pick<Deps, 'reads'>, read: StandingRead): ScriptRead | null {
  if (read.spec.kind !== 'script' || deps.reads.script(read.spec)?.kind !== 'check') return null;
  return { ...read.spec, sinceMinutes: PROOF_EVERY_MINUTES };
}

/** Why a `watch` item cannot stand on the feature read it names; null when it can, or names none. */
export function featureReadRefusal(
  deps: Pick<SupervisorDeps, 'store' | 'reads' | 'config'>,
  goal: number,
  item: ProofItem,
): string | null {
  const id = featureReadId(item.how);
  if (id === null) return null;
  const name = `${item.id}: read #${String(id)}`;
  if (item.kind !== 'watch') return `${item.id}: only a watch item can stand on its feature's standing read`;
  const feature = liveFeatureOf(deps, goal);
  if (feature === null) return `${name}: your goal has no live feature supervisor`;
  const read = deps.store.reads.getStanding(id);
  if (read === null || read.owner !== feature)
    return `${name} is not a standing read of your feature #${String(feature)}`;
  if (read.status !== 'active') return `${name} is ${read.status}`;
  if (checkSpec(deps, read) === null) return `${name} does not run a check script, so its readings carry no verdict`;
  return null;
}

/** The read a `watch` item stands for: its `how` names a check script that needs nothing but its environment. */
function proofSpec(item: ProofItem, script: SourceScript | null): ScriptRead | null {
  if (item.kind !== 'watch' || script === null || script.kind !== 'check') return null;
  const args = script.args.map((a) => a.name);
  if (args.length === 0) return { kind: 'script', script: script.name, args: {}, sinceMinutes: PROOF_EVERY_MINUTES };
  const [only] = script.args;
  if (args.length !== 1 || only?.name !== 'environment' || only.type !== 'string' || item.environment === undefined)
    return null;
  return {
    kind: 'script',
    script: script.name,
    args: { environment: item.environment },
    sinceMinutes: PROOF_EVERY_MINUTES,
  };
}

/** A `watch` item naming its feature's read stands on a copy of that read's spec, owned by the goal. */
function itemSpec(deps: Deps, item: ProofItem): ScriptRead | null {
  const id = featureReadId(item.how);
  if (id === null) return proofSpec(item, deps.reads.library.get(item.how.trim()));
  const read = deps.store.reads.getStanding(id);
  return item.kind === 'watch' && read !== null ? checkSpec(deps, read) : null;
}

/**
 * Sets up a standing read for every `watch` item of an accepted proof plan that names a check script,
 * once the goal's watch has started and until its limit. Each is set up once per goal, item and spec: one
 * its owner stopped is not set up again until a newer plan words the item differently, and one a newer
 * plan rewords or drops is ended.
 */
export function setUpProofReads(deps: Deps, now: Date): void {
  const { store } = deps;
  for (const row of store.supervisor.list()) {
    const goal = row.goal;
    if (!isIssueKey(goal) || isFeature(deps, goal) || row.status === 'retired') continue;
    if (row.watchStartedAt === null || row.watchLimitAt === null) continue;
    if (Date.parse(row.watchLimitAt) <= now.getTime()) continue;
    const plan = store.supervisor.newestProofPlan(goal);
    if (plan?.status !== 'accepted') continue;
    retireDroppedReads(deps, goal, plan.items, plan.version);
    for (const item of plan.items) {
      const spec = specToSetUp(deps, goal, item, plan.version);
      if (spec === null) continue;
      store.reads.addStanding({
        owner: goal,
        spec,
        everyMinutes: PROOF_EVERY_MINUTES,
        untilAt: row.watchLimitAt,
        condition: { kind: 'always' },
        deliver: 'next',
        reason: `proof plan v${String(plan.version)}, ${item.id}: ${item.what}`,
        nextDueAt: now.toISOString(),
        lastRunId: null,
        lastAnswered: null,
        proofItem: item.id,
      });
    }
  }
}

/** The spec to read an item by, or null where none is needed; a read of the item worded otherwise is ended. */
function specToSetUp(deps: Deps, goal: number, item: ProofItem, version: number): ScriptRead | null {
  const spec = itemSpec(deps, item);
  const held = deps.store.reads.proofReadOf(goal, item.id);
  if (held === null || endedForPlan(held)) return spec;
  if (JSON.stringify(held.spec) === JSON.stringify(spec)) return null;
  deps.store.reads.endStanding(held.id, 'ended', `superseded by proof plan v${String(version)}`);
  return spec;
}

const PLAN_ENDED = /^(superseded by|dropped from) proof plan v/;

/** A read the harness itself ended for a plan's wording, not one its owner stopped or that ran out. */
function endedForPlan(read: StandingRead): boolean {
  return read.status === 'ended' && PLAN_ENDED.test(read.endedWhy ?? '');
}

/** An active proof read whose item the newest accepted plan no longer carries reads nothing it asks. */
function retireDroppedReads(deps: Deps, goal: number, items: readonly ProofItem[], version: number): void {
  const ids = new Set(items.map((i) => i.id));
  for (const read of deps.store.reads.activeStanding(goal))
    if (read.proofItem !== null && !ids.has(read.proofItem))
      deps.store.reads.endStanding(read.id, 'ended', `dropped from proof plan v${String(version)}`);
}

/**
 * Records a proof read's reading as evidence, by the harness, with its output under it. Its event is
 * held for the goal's next wake unless the verdict differs from the item's last.
 */
export function recordProofReading(deps: Deps, read: StandingRead, run: ReadRun): void {
  const { store, events } = deps;
  const item = read.proofItem!;
  const before = store.supervisor
    .listEvidence(read.owner)
    .filter((e) => e.item === item)
    .at(-1);
  const verdict = run.status === 'answered' ? (run.verdict ?? 'unknown') : 'unknown';
  const spec = read.spec;
  const evidence = store.supervisor.recordEvidence({
    goal: read.owner,
    item,
    environment:
      spec.kind === 'script' && typeof spec.args['environment'] === 'string' ? spec.args['environment'] : null,
    verdict,
    seen: run.seen ?? 0,
    summary: run.summary,
    detail: JSON.stringify(
      { read: read.id, run: run.id, status: run.status, detail: run.detail, values: run.values, rows: run.rows },
      null,
      2,
    ),
    capture: null,
    byAgent: null,
  });
  events.enqueue({
    goal: read.owner,
    kind: 'evidence',
    summary: `${evidence.item}: ${evidence.verdict}, seen ${String(evidence.seen)} — ${evidence.summary}`,
    payload: {
      evidence: evidence.id,
      item: evidence.item,
      verdict: evidence.verdict,
      seen: evidence.seen,
      read: read.id,
    },
    dedupeKey: `evidence:${String(evidence.id)}`,
    held: before !== undefined && before.verdict === verdict,
  });
}
