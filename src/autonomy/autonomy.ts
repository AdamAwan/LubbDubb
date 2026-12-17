import { z } from 'zod';
import type { ErrorRecorder } from '../errorLog.js';
import { onHumanTaskSettled, settleHumanTask } from '../humanTaskSettle.js';
import { issueOriginNumber, issueOriginRef, issueSubtreeNumber } from '../issueOrigins.js';
import { GOAL_KINDS } from '../mcp/goalAppraisal.js';
import { prNumberOf, shortDay } from '../primitives.js';
import type { SourceReads } from '../sources/reads.js';
import type { Store } from '../store/store.js';
import type { SupervisorEvents } from '../supervisor/events.js';
import { sendBackProofPlan } from '../supervisor/proofPlans.js';
import { prGoals } from '../supervisor/sources.js';
import { VERDICT_SUPERSEDED, verdictOutcomeOf } from '../supervisor/verdict.js';
import type {
  AutonomyPass,
  AutonomyReading,
  GoalKind,
  HumanTask,
  KindAutonomy,
  ProofPlan,
  Reading,
  SignOff,
  SignOffSwitch,
  SwitchBy,
  SwitchChange,
  SwitchState,
} from '../types.js';
import { EARNED_WINDOW_MS, earnedOf, type EarnedFacts } from './earned.js';

// → docs/spec/autonomy.md

const KINDS = GOAL_KINDS;
const SIGN_OFFS = ['proof_plan', 'merge', 'verdict'] as const satisfies readonly SignOff[];
const GATE_SCRIPT = 'release-gate';
const GATE_SINCE_MINUTES = 60;
const SPOT_CHECK_HOUR = 9;
const SPOT_CHECK_TITLE = 'Spot-check what went through for you';

const KIND_SAID: Record<GoalKind, string> = { feature: 'features', bug: 'bug fixes', tech_debt: 'tech debt' };
const SIGN_OFF_SAID: Record<SignOff, string> = { proof_plan: 'proof plan', merge: 'merge', verdict: 'verdict' };

export type ReleaseGate = { gated: true; by: string | null } | { gated: false; why: string };

/** A switch that lets a goal's sign-off go: its kind and the change that let it go. */
export interface LetGo {
  kind: GoalKind;
  change: SwitchChange;
  /** The authority, as the settled record's note names it. */
  authority: string;
}

interface AutonomyDeps {
  store: Store;
  errors: ErrorRecorder;
  events: SupervisorEvents;
  reads: SourceReads;
  now: () => Date;
}

type Refusal = { ok: false; code: 400 | 404 | 409; error: string };

/** `POST /api/autonomy/switch`: either state, from the operator. */
export const SwitchBody = z.object({
  kind: z.enum(KINDS, { error: `kind is one of ${KINDS.join(', ')}` }),
  signOff: z.enum(SIGN_OFFS, { error: `signOff is one of ${SIGN_OFFS.join(', ')}` }),
  state: z.enum(['ask', 'let_go'], { error: 'state is ask or let_go' }),
});

/** The switches, what they let through, and the daily spot-check. One per system. */
export class Autonomy {
  constructor(private readonly deps: AutonomyDeps) {
    onHumanTaskSettled(deps.store, (task) => this.spotCheckSettled(task));
  }

  kindOf(goal: number): GoalKind | null {
    return this.deps.store.verdicts.getAppraisal(issueOriginRef('root', goal))?.kind ?? null;
  }

  switchOf(kind: GoalKind, signOff: SignOff): SignOffSwitch {
    const change = this.current(kind, signOff);
    return change === null
      ? { signOff, state: 'ask', since: null, by: null, reason: null }
      : { signOff, state: change.state, since: change.at, by: change.by, reason: change.reason };
  }

  /** The switch letting this goal's sign-off go, or null where it asks — always for a goal with no kind. */
  letGo(goal: number, signOff: SignOff): LetGo | null {
    const kind = this.kindOf(goal);
    if (kind === null) return null;
    const change = this.current(kind, signOff);
    if (change === null || change.state !== 'let_go') return null;
    return {
      kind,
      change,
      authority: `${SIGN_OFF_SAID[signOff]} let go for ${KIND_SAID[kind]} by you on ${shortDay(change.at)}`,
    };
  }

  /** A merge the kind's switch lets through: let go, and held from customers by the release gate. Null asks. */
  async mergeLetGo(pr: number): Promise<{ kind: GoalKind; goal: number; note: string } | null> {
    const { store } = this.deps;
    if (KINDS.every((kind) => this.current(kind, 'merge')?.state !== 'let_go')) return null;
    const goal = prGoals(store, store.world.getWorldBaseline() ?? { issues: [] })(pr);
    const letGo = goal === null ? null : this.letGo(goal, 'merge');
    if (goal === null || letGo === null) return null;
    const gate = await this.releaseGate(goal);
    if (!gate.gated) return null;
    return { kind: letGo.kind, goal, note: `${letGo.authority}; gated by ${gate.by ?? 'the release gate'}` };
  }

  /** An operator's turn of a switch; null where it already stands so. */
  setSwitch(kind: GoalKind, signOff: SignOff, state: SwitchState): SwitchChange | null {
    return this.turn(kind, signOff, state, 'operator', null);
  }

  /** The harness's only turn: back to ask, with why. Null where the switch already asks. */
  takeBack(kind: GoalKind, signOff: SignOff, reason: string): SwitchChange | null {
    return this.turn(kind, signOff, 'ask', 'harness', reason);
  }

  recordPass(input: Omit<AutonomyPass, 'id' | 'at' | 'sentBackAt'>): void {
    this.deps.store.autonomy.recordPass(input);
  }

  releaseGateDeclared(): boolean {
    const script = this.deps.reads.library.get(GATE_SCRIPT);
    return (
      script !== null &&
      script.origin === 'project' &&
      script.kind === 'lookup' &&
      script.args.some((a) => a.name === 'goal')
    );
  }

  /** What the project's `release-gate` script says holds the goal; anything but `gated` is ungated. */
  async releaseGate(goal: number): Promise<ReleaseGate> {
    if (!this.releaseGateDeclared()) return { gated: false, why: `no ${GATE_SCRIPT} script is declared` };
    const arg = this.deps.reads.library.get(GATE_SCRIPT)?.args.find((a) => a.name === 'goal');
    try {
      const reading = await this.deps.reads.runUnrecorded({
        kind: 'script',
        script: GATE_SCRIPT,
        args: { goal: arg?.type === 'string' ? String(goal) : goal },
        sinceMinutes: GATE_SINCE_MINUTES,
      });
      return gateOf(reading);
    } catch (err) {
      this.deps.errors.record({
        source: 'runtime',
        message: `The ${GATE_SCRIPT} script for #${goal} could not be read; the merge asks.`,
        detail: (err as Error).stack ?? null,
      });
      return { gated: false, why: (err as Error).message };
    }
  }

  reading(): AutonomyReading {
    const { store } = this.deps;
    const lastSpotCheckAt = store.autonomy.markAt('spot_checked');
    const facts = this.earnedFacts();
    return {
      kinds: KINDS.map((kind): KindAutonomy => ({
        kind,
        switches: SIGN_OFFS.map((signOff) => this.switchOf(kind, signOff)),
        earned: earnedOf(facts(kind)),
      })),
      releaseGate: this.releaseGateDeclared(),
      lastSpotCheckAt,
      sinceSpotCheck: store.autonomy.listPassesSince(lastSpotCheckAt),
    };
  }

  /** The operator looked over what went through: the mark moves and the open card settles. */
  spotChecked(seen?: number | null): void {
    const { store } = this.deps;
    const unseen = store.autonomy
      .listPassesSince(store.autonomy.markAt('spot_checked'))
      .filter((p) => seen !== undefined && p.id > (seen ?? 0));
    const open = this.openSpotCheck();
    if (open !== null) settleHumanTask(store, { id: open.id, status: 'done', note: 'Spot-checked.' });
    const first = unseen.at(-1);
    store.autonomy.mark(
      'spot_checked',
      first === undefined ? undefined : new Date(Date.parse(first.at) - 1).toISOString(),
    );
  }

  /** A pass sent back from the spot-check: its switch asks again, and the work goes back the way a click would have sent it. */
  sendBackPass(id: number, note: string): { ok: true } | Refusal {
    const { store } = this.deps;
    const pass = store.autonomy.getPass(id);
    if (pass === null) return { ok: false, code: 404, error: `no pass ${id}` };
    if (store.autonomy.markSentBack(id) === null)
      return { ok: false, code: 409, error: `pass ${id} was sent back already` };
    this.takeBack(pass.kind, pass.signOff, `sent back from the spot-check: ${note}`);
    this.sendWorkBack(pass, note);
    return { ok: true };
  }

  /** The pulse's pass: take back what the record says to, then raise the day's spot-check. */
  run(now: Date = this.deps.now()): void {
    try {
      this.takeBackSentBack();
      this.raiseSpotCheck(now);
    } catch (err) {
      this.deps.errors.record({
        source: 'cycle',
        message: `The autonomy pass failed: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
    }
  }

  private current(kind: GoalKind, signOff: SignOff): SwitchChange | null {
    return this.deps.store.autonomy.currentSwitch(kind, signOff);
  }

  private turn(
    kind: GoalKind,
    signOff: SignOff,
    state: SwitchState,
    by: SwitchBy,
    reason: string | null,
  ): SwitchChange | null {
    if (this.switchOf(kind, signOff).state === state) return null;
    return this.deps.store.autonomy.recordSwitch({ kind, signOff, state, by, reason });
  }

  private sendWorkBack(pass: AutonomyPass, note: string): void {
    const { store, events } = this.deps;
    if (pass.signOff === 'verdict') {
      const taskId = /^human_task:([^:]+):/.exec(pass.ref)?.[1];
      if (taskId === undefined) return;
      store.humanTasks.reopenHumanTask(taskId, store.humanTasks.getHumanTask(taskId)?.detail ?? '');
      settleHumanTask(store, { id: taskId, status: 'declined', note: `Sent back from the spot-check: ${note}` });
      events.enqueue({
        goal: pass.goal,
        kind: 'operator_answered',
        summary: `verdict sent back from the spot-check: ${note}`,
        payload: { kind: 'outcome', task: taskId, status: 'declined', note },
        dedupeKey: `autonomy_pass:${pass.id}`,
      });
      return;
    }
    if (pass.signOff === 'proof_plan') {
      const version = Number(/^proof_plan:\d+:(\d+)$/.exec(pass.ref)?.[1] ?? NaN);
      const current = store.supervisor.newestProofPlan(pass.goal)?.version === version;
      if (current) sendBackProofPlan(store, pass.goal, version, note);
      events.enqueue({
        goal: pass.goal,
        kind: 'operator_answered',
        summary: current
          ? `proof plan v${version} sent back from the spot-check: ${note}`
          : `proof plan v${version}, since replaced, was sent back from the spot-check: ${note}`,
        payload: { kind: 'proof_plan', version, response: note },
        dedupeKey: `autonomy_pass:${pass.id}`,
      });
      return;
    }
    store.sendBacks.record({ goal: pass.goal, kind: 'spot_check', ref: `autonomy_pass:${pass.id}`, detail: note });
    events.enqueue({
      goal: pass.goal,
      kind: 'operator_answered',
      summary: `the merge let through (${pass.ref}) was sent back from the spot-check: ${note}`,
      payload: { kind: 'spot_check', ref: pass.ref, response: note },
      dedupeKey: `autonomy_pass:${pass.id}`,
    });
  }

  /** Work of a kind sent back after it merged takes that kind's merge and verdict switches back to ask. */
  private takeBackSentBack(): void {
    const { store } = this.deps;
    const loose = KINDS.flatMap((kind) =>
      (['merge', 'verdict'] as const).flatMap((signOff) => {
        const change = this.current(kind, signOff);
        return change?.state === 'let_go' ? [{ kind, signOff, since: change.at }] : [];
      }),
    );
    if (loose.length === 0) return;
    const earliest = loose.reduce((a, b) => (a < b.since ? a : b.since), loose[0]!.since);
    const sendBacks = store.sendBacks.listSince(earliest);
    if (sendBacks.length === 0) return;
    const merged = this.firstMerges(earliest);
    const kindOf = this.kindsOf();
    for (const { kind, signOff, since } of loose) {
      const hit = sendBacks.find((s) => {
        const at = merged.get(s.goal);
        return s.at >= since && at !== undefined && s.at >= at && kindOf(s.goal) === kind;
      });
      if (hit !== undefined)
        this.takeBack(
          kind,
          signOff,
          `#${hit.goal} was sent back after it merged (${hit.kind}): ${hit.detail ?? 'no note'}`,
        );
    }
  }

  /** Each goal's first merge at or after `since`. */
  private firstMerges(since: string): Map<number, string> {
    const { store } = this.deps;
    const goalOf = prGoals(store, store.world.getWorldBaseline() ?? { issues: [] });
    const out = new Map<number, string>();
    const justBefore = new Date(Date.parse(since) - 1).toISOString();
    for (const event of store.world.listWorldEventsOfKindsSince(justBefore, ['pr_merged'])) {
      const pr = event.ref === null ? null : prNumberOf(event.ref);
      const goal = pr === null ? null : goalOf(pr);
      if (goal !== null && !out.has(goal)) out.set(goal, event.createdAt);
    }
    return out;
  }

  private openSpotCheck(): HumanTask | null {
    return this.deps.store.humanTasks.listHumanTasksOfKind('spot_check').find((t) => t.status === 'open') ?? null;
  }

  private raiseSpotCheck(now: Date): void {
    const { store } = this.deps;
    const due = new Date(now.getFullYear(), now.getMonth(), now.getDate(), SPOT_CHECK_HOUR).toISOString();
    if (now.toISOString() < due) return;
    const raised = store.autonomy.markAt('spot_check_raised');
    if (raised !== null && raised >= due) return;
    const passes = store.autonomy.listPassesSince(store.autonomy.markAt('spot_checked'));
    if (passes.length === 0) return;
    store.autonomy.mark('spot_check_raised', now.toISOString());
    if (this.openSpotCheck() !== null) return;
    const detail = spotCheckDetail(passes);
    const recorded = store.humanTasks.recordHumanTask({
      kind: 'spot_check',
      title: SPOT_CHECK_TITLE,
      detail,
      whyYou: 'Your switches let these through without a click; only you can say they were right.',
      originRef: null,
      agentId: null,
      taskId: null,
    });
    if (!recorded.created && recorded.task.status !== 'open')
      store.humanTasks.reopenHumanTask(recorded.task.id, detail);
  }

  private spotCheckSettled(task: HumanTask): void {
    if (task.kind !== 'spot_check' || task.status !== 'done') return;
    this.deps.store.autonomy.mark('spot_checked', task.resolvedAt ?? undefined);
  }

  /** Each goal's kind as its appraisal says, read once; a goal with none has no kind. */
  private kindsOf(): (goal: number) => GoalKind | null {
    const kinds = this.typedGoals();
    return (goal) => kinds.get(goal) ?? null;
  }

  private typedGoals(): Map<number, GoalKind> {
    const kinds = new Map<number, GoalKind>();
    for (const appraisal of this.deps.store.verdicts.listAppraisals()) {
      const goal = issueOriginNumber('root', appraisal.originRef);
      if (goal !== null && appraisal.kind !== null) kinds.set(goal, appraisal.kind);
    }
    return kinds;
  }

  /** Each typed goal's newest proof plan and the versions sent back since `from`: what earned reads of them. */
  private proofPlansSince(goals: Iterable<number>, from: string): ProofPlan[] {
    const { supervisor } = this.deps.store;
    return [...goals].flatMap((goal) => {
      const newest = supervisor.newestProofPlan(goal);
      if (newest === null) return [];
      const sentBack = supervisor.sentBackProofPlans(goal, from).filter((p) => p.version !== newest.version);
      return [newest, ...sentBack].filter((p) => p.createdAt >= from);
    });
  }

  private earnedFacts(): (kind: GoalKind) => EarnedFacts {
    const { store } = this.deps;
    const now = this.deps.now().getTime();
    const from = new Date(now - EARNED_WINDOW_MS).toISOString();
    const kinds = this.typedGoals();
    const kindOf = (goal: number): GoalKind | null => kinds.get(goal) ?? null;
    const proofPlans = this.proofPlansSince(kinds.keys(), from);
    const merges = [...this.firstMerges(from)].map(([goal, at]) => ({ goal, at }));
    const sendBacks = store.sendBacks.listSince(from);
    const outcomes = store.humanTasks.listHumanTasksOfKindSince('outcome', from).flatMap((t) => {
      const goal = issueSubtreeNumber(t.originRef);
      if (goal === null || t.resolution === VERDICT_SUPERSEDED) return [];
      const { id, status, createdAt, resolvedAt } = t;
      return [{ id, goal, status, outcome: verdictOutcomeOf(t.title), createdAt, resolvedAt }];
    });
    const passes = store.autonomy.listPassesSince(from);
    const releaseGate = this.releaseGateDeclared();
    return (kind) => ({
      now,
      releaseGate,
      proofPlans: proofPlans.filter((p) => kindOf(p.goal) === kind),
      merges: merges.filter((m) => kindOf(m.goal) === kind),
      sendBacks: sendBacks.filter((s) => kindOf(s.goal) === kind),
      outcomes: outcomes.filter((o) => kindOf(o.goal) === kind),
      passes: passes.filter((p) => p.kind === kind),
    });
  }
}

function gateOf(reading: Reading): ReleaseGate {
  if (reading.status !== 'answered') return { gated: false, why: reading.detail ?? reading.summary };
  const row = reading.rows?.[0];
  if (row?.gate !== 'gated') return { gated: false, why: `it answered ${String(row?.gate ?? 'nothing')}` };
  const by = typeof row.by === 'string' ? row.by.trim() : '';
  return { gated: true, by: by === '' ? null : by };
}

function spotCheckDetail(passes: readonly AutonomyPass[]): string {
  const lines = KINDS.flatMap((kind) => {
    const of = passes.filter((p) => p.kind === kind);
    if (of.length === 0) return [];
    return [
      `${KIND_SAID[kind][0]!.toUpperCase()}${KIND_SAID[kind].slice(1)}:`,
      ...of.map((p) => `- ${SIGN_OFF_SAID[p.signOff]} on #${p.goal} (${p.ref}), ${p.at}: ${p.note}`),
    ];
  });
  return [
    `${passes.length} sign-off${passes.length === 1 ? '' : 's'} went through without a click since the last spot-check.`,
    'Send back any that should not have; the rest need nothing.',
    '',
    ...lines,
  ].join('\n');
}
