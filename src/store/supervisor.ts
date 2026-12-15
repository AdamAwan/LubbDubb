import type {
  EvidenceVerdict,
  FeedKind,
  FeedRow,
  GoalEvidence,
  OwnerCase,
  ProofItem,
  ProofPlan,
  ProofPlanStatus,
  ReviewDecision,
  Supervisor,
  SupervisorEvent,
  SupervisorEventKind,
  SupervisorPick,
  SupervisorPickStatus,
  SupervisorSession,
  SupervisorStatus,
  SupervisorTimer,
  SupervisorWake,
  SupervisorWakeOutcome,
} from '../types.js';
import {
  supervisorFrom,
  eventFrom,
  pickFrom,
  timerFrom,
  feedFrom,
  wakeFrom,
  proofPlanFrom,
  evidenceFrom,
  LAST_WORD_SQL,
  RESERVED_ROWS_SQL,
  type SupervisorRow,
  type EventRow,
  type PickRow,
  type TimerRow,
  type FeedDbRow,
  type WakeRow,
  type ProofPlanRow,
  reviewDecisionFrom,
  type EvidenceRow,
  type ReviewDecisionRow,
} from './rows/supervisor.js';
import type { AgentUsage } from '../types.js';
import type { StoreContext } from './context.js';
import type { ColumnMigrations } from './migrate.js';

// → docs/spec/supervisor.md, docs/spec/moves.md, docs/spec/post-merge.md, docs/spec/feed.md

export const SUPERVISOR_COLUMNS: ColumnMigrations = {
  supervisor_wakes: {
    ended_at: 'TEXT',
    outcome: 'TEXT',
    cost_usd: 'REAL',
    input_tokens: 'INTEGER',
    output_tokens: 'INTEGER',
    session_id: 'TEXT',
    cache_read_tokens: 'INTEGER',
    cache_creation_tokens: 'INTEGER',
  },
  supervisor_picks: {
    wake_id: 'TEXT',
  },
  supervisor_events: {
    held: 'INTEGER NOT NULL DEFAULT 0',
  },
  proof_plans: {
    cannot_check: 'TEXT',
  },
};

export class SupervisorStore {
  /** Each goal's decisions on the review across its pull requests. → docs/spec/review-across-parts.md */
  readonly reviewDecisions: ReviewDecisionStore;

  constructor(private readonly ctx: StoreContext) {
    this.reviewDecisions = new ReviewDecisionStore(ctx);
  }

  get(goal: number): Supervisor | null {
    const row = this.ctx.prep(`SELECT * FROM supervisors WHERE goal = ?`).get(goal) as SupervisorRow | undefined;
    return row ? supervisorFrom(row) : null;
  }

  ensure(goal: number): { supervisor: Supervisor; created: boolean } {
    const created =
      this.ctx
        .prep(`INSERT INTO supervisors (goal, created_at) VALUES (?, ?) ON CONFLICT(goal) DO NOTHING`)
        .run(goal, this.ctx.now()).changes > 0;
    return { supervisor: this.get(goal)!, created };
  }

  list(): Supervisor[] {
    const rows = this.ctx
      .prep(`SELECT * FROM supervisors WHERE status != 'retired' ORDER BY goal ASC`)
      .all() as SupervisorRow[];
    return rows.map(supervisorFrom);
  }

  setStatus(goal: number, status: SupervisorStatus): void {
    this.ctx.prep(`UPDATE supervisors SET status = ? WHERE goal = ?`).run(status, goal);
  }

  setSession(goal: number, sessionId: string | null): void {
    this.ctx.prep(`UPDATE supervisors SET session_id = ?, session_turns = 0 WHERE goal = ?`).run(sessionId, goal);
  }

  bumpTurns(goal: number): void {
    this.ctx
      .prep(`UPDATE supervisors SET turns = turns + 1, session_turns = session_turns + 1 WHERE goal = ?`)
      .run(goal);
  }

  setNotes(goal: number, notes: string): void {
    this.ctx.prep(`UPDATE supervisors SET notes = ? WHERE goal = ?`).run(notes, goal);
  }

  /** Replaces an owner's case; false where it already read that way. */
  setCase(owner: number, text: string): boolean {
    if (this.getCase(owner)?.text === text) return false;
    this.ctx
      .prep(
        `INSERT INTO owner_cases (owner, text, written_at) VALUES (?, ?, ?)
         ON CONFLICT(owner) DO UPDATE SET text = excluded.text, written_at = excluded.written_at`,
      )
      .run(owner, text, this.ctx.now());
    return true;
  }

  getCase(owner: number): OwnerCase | null {
    const row = this.ctx.prep(`SELECT owner, text, written_at FROM owner_cases WHERE owner = ?`).get(owner) as
      { owner: number; text: string; written_at: string } | undefined;
    return row === undefined ? null : { owner: row.owner, text: row.text, writtenAt: row.written_at };
  }

  lastCaseAt(): string | null {
    const row = this.ctx.prep(`SELECT MAX(written_at) AS at FROM owner_cases`).get() as { at: string | null };
    return row.at;
  }

  recordWakeSuccess(goal: number): void {
    this.ctx.prep(`UPDATE supervisors SET failed_wakes = 0 WHERE goal = ?`).run(goal);
  }

  /** The count of failed wakes in a row, this one included. */
  recordWakeFailure(goal: number): number {
    const row = this.ctx
      .prep(`UPDATE supervisors SET failed_wakes = failed_wakes + 1 WHERE goal = ? RETURNING failed_wakes`)
      .get(goal) as { failed_wakes: number } | undefined;
    return row?.failed_wakes ?? 0;
  }

  setWatch(goal: number, startedAt: string, limitAt: string): void {
    this.ctx
      .prep(`UPDATE supervisors SET watch_started_at = ?, watch_limit_at = ? WHERE goal = ?`)
      .run(startedAt, limitAt, goal);
  }

  retire(goal: number): void {
    this.setStatus(goal, 'retired');
  }

  startWake(goal: number, wakeId: string, sessionId: string | null = null): void {
    const at = this.ctx.now();
    this.ctx
      .prep(`INSERT INTO supervisor_wakes (wake_id, goal, started_at, session_id) VALUES (?, ?, ?, ?)`)
      .run(wakeId, goal, at, sessionId);
    this.ctx.prep(`UPDATE supervisors SET last_wake_at = ? WHERE goal = ?`).run(at, goal);
  }

  /** A wake is dated at its start, and counts once it ends. → docs/spec/observability.md#two-tables-of-deltas-added-in-one-place */
  sumWakeCostSince(sinceIso: string): number {
    const row = this.ctx
      .prep(`SELECT COALESCE(SUM(cost_usd), 0) AS total FROM supervisor_wakes WHERE started_at >= ?`)
      .get(sinceIso) as { total: number };
    return row.total;
  }

  endWake(wakeId: string, outcome: SupervisorWakeOutcome, usage: Omit<AgentUsage, 'numTurns'> | null): void {
    this.ctx
      .prep(
        `UPDATE supervisor_wakes SET ended_at = ?, outcome = ?, cost_usd = ?, input_tokens = ?, output_tokens = ?,
         cache_read_tokens = ?, cache_creation_tokens = ? WHERE wake_id = ?`,
      )
      .run(
        this.ctx.now(),
        outcome,
        usage?.costUsd ?? null,
        usage?.inputTokens ?? null,
        usage?.outputTokens ?? null,
        usage?.cacheReadTokens ?? null,
        usage?.cacheCreationTokens ?? null,
        wakeId,
      );
  }

  /** Newest first. */
  listWakes(goal: number, limit: number): SupervisorWake[] {
    const rows = this.ctx
      .prep(`SELECT * FROM supervisor_wakes WHERE goal = ? ORDER BY started_at DESC, rowid DESC LIMIT ?`)
      .all(goal, limit) as WakeRow[];
    return rows.map(wakeFrom);
  }

  listWakesSince(since: string): SupervisorWake[] {
    const rows = this.ctx
      .prep(`SELECT * FROM supervisor_wakes WHERE started_at >= ? ORDER BY started_at ASC, rowid ASC`)
      .all(since) as WakeRow[];
    return rows.map(wakeFrom);
  }

  /** The goal's sessions, newest first, each with the wakes it took. */
  listSessions(goal: number): SupervisorSession[] {
    return this.ctx
      .prep(
        `SELECT session_id AS sessionId, COUNT(*) AS wakes, MIN(started_at) AS firstAt, MAX(started_at) AS lastAt
         FROM supervisor_wakes WHERE goal = ? AND session_id IS NOT NULL
         GROUP BY session_id ORDER BY MAX(started_at) DESC, MAX(rowid) DESC`,
      )
      .all(goal) as SupervisorSession[];
  }

  countUndeliveredEvents(goal: number): number {
    const row = this.ctx
      .prep(`SELECT COUNT(*) AS n FROM supervisor_events WHERE goal = ? AND delivered_at IS NULL`)
      .get(goal) as { n: number };
    return row.n;
  }

  /** Every pending timer, soonest first. */
  allPendingTimers(limit: number): SupervisorTimer[] {
    const rows = this.ctx
      .prep(`SELECT * FROM supervisor_timers WHERE fired_at IS NULL ORDER BY due_at ASC, id ASC LIMIT ?`)
      .all(limit) as TimerRow[];
    return rows.map(timerFrom);
  }

  /** Wakes that never launched a turn are not counted. */
  countWakesSince(goal: number | null, sinceIso: string): number {
    return this.countedWakeStarts(goal, sinceIso).length;
  }

  /** When each wake the budget counts started, oldest first; one that never launched a turn is not counted. */
  countedWakeStarts(goal: number | null, sinceIso: string): string[] {
    const launched = `(outcome IS NULL OR outcome NOT IN ('unlaunched', 'unauthenticated'))`;
    const sql = `SELECT started_at FROM supervisor_wakes WHERE ${goal === null ? '' : 'goal = @goal AND '}started_at >= @since AND ${launched} ORDER BY started_at`;
    return (this.ctx.prep(sql).all({ goal, since: sinceIso }) as { started_at: string }[]).map((r) => r.started_at);
  }

  /** The operator gives every spent wake back. → docs/spec/supervisor.md#budget */
  resetWakeBudget(at: string): void {
    this.ctx.prep(`INSERT OR REPLACE INTO supervisor_budget_resets (id, at) VALUES (1, ?)`).run(at);
  }

  lastWakeBudgetReset(): string | null {
    return (this.ctx.prep(`SELECT MAX(at) AS at FROM supervisor_budget_resets`).get() as { at: string | null }).at;
  }

  /** False, writing nothing, when an event with this dedupe key already exists. */
  enqueueEvent(input: {
    goal: number;
    kind: SupervisorEventKind;
    summary: string;
    payload?: Record<string, unknown>;
    dedupeKey?: string | null;
    held?: boolean;
  }): boolean {
    return (
      this.ctx
        .prep(
          `INSERT INTO supervisor_events (goal, kind, summary, payload, dedupe_key, created_at, held)
           VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        )
        .run(
          input.goal,
          input.kind,
          input.summary,
          JSON.stringify(input.payload ?? {}),
          input.dedupeKey ?? null,
          this.ctx.now(),
          input.held === true ? 1 : 0,
        ).changes > 0
    );
  }

  undeliveredEvents(goal: number): SupervisorEvent[] {
    const rows = this.ctx
      .prep(`SELECT * FROM supervisor_events WHERE goal = ? AND delivered_at IS NULL ORDER BY id ASC`)
      .all(goal) as EventRow[];
    return rows.map(eventFrom);
  }

  /** Goals holding an undelivered event no wake has claimed, and that is not held for the next wake. */
  goalsWithUndeliveredEvents(): number[] {
    const rows = this.ctx
      .prep(
        `SELECT DISTINCT goal FROM supervisor_events WHERE delivered_at IS NULL AND wake_id IS NULL AND held = 0
         ORDER BY goal ASC`,
      )
      .all() as { goal: number }[];
    return rows.map((r) => r.goal);
  }

  claimEvents(goal: number, wakeId: string): SupervisorEvent[] {
    const rows = this.ctx
      .prep(
        `UPDATE supervisor_events SET wake_id = ? WHERE goal = ? AND delivered_at IS NULL AND wake_id IS NULL RETURNING *`,
      )
      .all(wakeId, goal) as EventRow[];
    return rows.sort((a, b) => a.id - b.id).map(eventFrom);
  }

  acknowledgeEvents(wakeId: string): void {
    this.ctx
      .prep(`UPDATE supervisor_events SET delivered_at = ? WHERE wake_id = ? AND delivered_at IS NULL`)
      .run(this.ctx.now(), wakeId);
  }

  releaseEvents(wakeId: string): void {
    this.ctx.prep(`UPDATE supervisor_events SET wake_id = NULL WHERE wake_id = ? AND delivered_at IS NULL`).run(wakeId);
  }

  /** Every claim no turn acknowledged, released: at boot, when no wake can be running. */
  releaseAllClaims(): number {
    return this.ctx
      .prep(`UPDATE supervisor_events SET wake_id = NULL WHERE wake_id IS NOT NULL AND delivered_at IS NULL`)
      .run().changes;
  }

  addPick(input: {
    goal: number;
    key: string | null;
    action: unknown;
    note: string | null;
    reason: string;
    wakeId?: string | null;
  }): SupervisorPick {
    const row = this.ctx
      .prep(
        `INSERT INTO supervisor_picks (goal, menu_key, action, note, reason, created_at, wake_id)
         VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(
        input.goal,
        input.key,
        input.action === null || input.action === undefined ? null : JSON.stringify(input.action),
        input.note,
        input.reason,
        this.ctx.now(),
        input.wakeId ?? null,
      ) as PickRow;
    return pickFrom(row);
  }

  pendingPicks(goal?: number): SupervisorPick[] {
    const rows = this.ctx
      .prep(`SELECT * FROM supervisor_picks WHERE status = 'pending' AND (? IS NULL OR goal = ?) ORDER BY id ASC`)
      .all(goal ?? null, goal ?? null) as PickRow[];
    return rows.map(pickFrom);
  }

  listPicks(): SupervisorPick[] {
    return (this.ctx.prep(`SELECT * FROM supervisor_picks ORDER BY id ASC`).all() as PickRow[]).map(pickFrom);
  }

  countPendingPicks(goal: number): number {
    const row = this.ctx
      .prep(`SELECT COUNT(*) AS n FROM supervisor_picks WHERE status = 'pending' AND goal = ?`)
      .get(goal) as { n: number };
    return row.n;
  }

  closePick(id: number, status: Exclude<SupervisorPickStatus, 'pending'>, detail: string | null): void {
    this.ctx
      .prep(`UPDATE supervisor_picks SET status = ?, detail = ?, closed_at = ? WHERE id = ? AND status = 'pending'`)
      .run(status, detail, this.ctx.now(), id);
  }

  getPick(id: number): SupervisorPick | null {
    const row = this.ctx.prep(`SELECT * FROM supervisor_picks WHERE id = ?`).get(id) as PickRow | undefined;
    return row ? pickFrom(row) : null;
  }

  getWake(wakeId: string): SupervisorWake | null {
    const row = this.ctx.prep(`SELECT * FROM supervisor_wakes WHERE wake_id = ?`).get(wakeId) as WakeRow | undefined;
    return row ? wakeFrom(row) : null;
  }

  /** The events a wake was handed, oldest first. */
  eventsOfWake(wakeId: string): SupervisorEvent[] {
    const rows = this.ctx
      .prep(`SELECT * FROM supervisor_events WHERE wake_id = ? ORDER BY id`)
      .all(wakeId) as EventRow[];
    return rows.map(eventFrom);
  }

  eventByDedupe(dedupeKey: string): SupervisorEvent | null {
    const row = this.ctx.prep(`SELECT * FROM supervisor_events WHERE dedupe_key = ?`).get(dedupeKey) as
      EventRow | undefined;
    return row ? eventFrom(row) : null;
  }

  addTimer(input: { goal: number; dueAt: string; note: string }): SupervisorTimer {
    const row = this.ctx
      .prep(`INSERT INTO supervisor_timers (goal, due_at, note, created_at) VALUES (?, ?, ?, ?) RETURNING *`)
      .get(input.goal, input.dueAt, input.note, this.ctx.now()) as TimerRow;
    return timerFrom(row);
  }

  pendingTimers(goal: number): SupervisorTimer[] {
    const rows = this.ctx
      .prep(`SELECT * FROM supervisor_timers WHERE goal = ? AND fired_at IS NULL ORDER BY due_at ASC, id ASC`)
      .all(goal) as TimerRow[];
    return rows.map(timerFrom);
  }

  dueTimers(nowIso: string): SupervisorTimer[] {
    const rows = this.ctx
      .prep(`SELECT * FROM supervisor_timers WHERE fired_at IS NULL AND due_at <= ? ORDER BY due_at ASC, id ASC`)
      .all(nowIso) as TimerRow[];
    return rows.map(timerFrom);
  }

  markTimerFired(id: number): void {
    this.ctx
      .prep(`UPDATE supervisor_timers SET fired_at = ? WHERE id = ? AND fired_at IS NULL`)
      .run(this.ctx.now(), id);
  }

  appendFeed(input: { goal: number | null; wakeId: string | null; kind: FeedKind; text: string }): FeedRow {
    const row = this.ctx
      .prep(`INSERT INTO supervisor_feed (at, goal, wake_id, kind, text) VALUES (?, ?, ?, ?, ?) RETURNING *`)
      .get(this.ctx.now(), input.goal, input.wakeId, input.kind, input.text) as FeedDbRow;
    return feedFrom(row);
  }

  /** Newest first. A reserved supervisor's rows have no goal, so `reserved` finds them through its wakes. → docs/spec/feed.md#streaming */
  listFeed(query: { limit: number; goal?: number; before?: number; reserved?: boolean }): FeedRow[] {
    const { goal = null, before = null, limit } = query;
    const [where, ...goals] = query.reserved ? [RESERVED_ROWS_SQL, goal] : ['(? IS NULL OR goal = ?)', goal, goal];
    const sql = `SELECT * FROM supervisor_feed WHERE ${where} AND (? IS NULL OR id < ?) ORDER BY id DESC LIMIT ?`;
    return (this.ctx.prep(sql).all(...goals, before, before, limit) as FeedDbRow[]).map(feedFrom);
  }

  /** Oldest first: rows of these kinds written at or after `iso`, at most `limit` of the newest. → docs/spec/standup.md#what-it-is-shown */
  listFeedSince(iso: string, kinds: readonly FeedKind[], limit: number): FeedRow[] {
    const rows = this.ctx
      .prep(
        `SELECT * FROM supervisor_feed WHERE at >= ? AND kind IN (SELECT value FROM json_each(?)) ORDER BY id DESC LIMIT ?`,
      )
      .all(iso, JSON.stringify(kinds), limit) as FeedDbRow[];
    return rows.reverse().map(feedFrom);
  }

  /** The newest row in which the goal's supervisor chose, asked, decided or was refused. → docs/spec/feed.md#streaming */
  lastWord(goal: number, reserved = false): FeedRow | null {
    const row = this.ctx
      .prep(
        `SELECT * FROM supervisor_feed WHERE ${reserved ? RESERVED_ROWS_SQL : 'goal = ?'} AND kind IN (${LAST_WORD_SQL})
         ORDER BY id DESC LIMIT 1`,
      )
      .get(goal) as FeedDbRow | undefined;
    return row ? feedFrom(row) : null;
  }

  deleteFeedBefore(iso: string): number {
    return this.ctx.prep(`DELETE FROM supervisor_feed WHERE at < ?`).run(iso).changes;
  }

  writeProofPlan(input: {
    goal: number;
    items: ProofItem[];
    doneWhen: string;
    cannotCheck?: string | null;
  }): ProofPlan {
    const row = this.ctx
      .prep(
        `INSERT INTO proof_plans (goal, version, items, done_when, cannot_check, created_at)
         VALUES (?, (SELECT COALESCE(MAX(version), 0) + 1 FROM proof_plans WHERE goal = ?), ?, ?, ?, ?) RETURNING *`,
      )
      .get(
        input.goal,
        input.goal,
        JSON.stringify(input.items),
        input.doneWhen,
        input.cannotCheck ?? null,
        this.ctx.now(),
      ) as ProofPlanRow;
    return proofPlanFrom(row);
  }

  newestProofPlan(goal: number): ProofPlan | null {
    const row = this.ctx.prep(`SELECT * FROM proof_plans WHERE goal = ? ORDER BY version DESC LIMIT 1`).get(goal) as
      ProofPlanRow | undefined;
    return row ? proofPlanFrom(row) : null;
  }

  /** The goal's proof plans the operator sent back, written at or after `since`, newest first. */
  sentBackProofPlans(goal: number, since: string): ProofPlan[] {
    const rows = this.ctx
      .prep(
        `SELECT * FROM proof_plans WHERE goal = ? AND status = 'sent_back' AND created_at >= ? ORDER BY version DESC`,
      )
      .all(goal, since) as ProofPlanRow[];
    return rows.map(proofPlanFrom);
  }

  setProofPlanStatus(goal: number, version: number, status: ProofPlanStatus, note: string | null): void {
    this.ctx
      .prep(`UPDATE proof_plans SET status = ?, note = ? WHERE goal = ? AND version = ?`)
      .run(status, note, goal, version);
  }

  recordEvidence(input: {
    goal: number;
    item: string;
    environment: string | null;
    verdict: EvidenceVerdict;
    seen: number;
    summary: string;
    detail: string;
    capture: string | null;
    byAgent: string | null;
  }): GoalEvidence {
    const row = this.ctx
      .prep(
        `INSERT INTO goal_evidence (goal, item, environment, verdict, seen, summary, detail, capture, by_agent, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(
        input.goal,
        input.item,
        input.environment,
        input.verdict,
        input.seen,
        input.summary,
        input.detail,
        input.capture,
        input.byAgent,
        this.ctx.now(),
      ) as EvidenceRow;
    return evidenceFrom(row);
  }

  listEvidence(goal: number): GoalEvidence[] {
    const rows = this.ctx.prep(`SELECT * FROM goal_evidence WHERE goal = ? ORDER BY id ASC`).all(goal) as EvidenceRow[];
    return rows.map(evidenceFrom);
  }

  /** Every goal's evidence, each row without its capture. */
  listAllEvidence(): GoalEvidence[] {
    const sql = `SELECT *, NULL AS capture FROM goal_evidence ORDER BY id ASC`;
    const rows = this.ctx.prep(sql).all() as EvidenceRow[];
    return rows.map(evidenceFrom);
  }

  evidenceCapture(goal: number, id: number): string | null {
    const row = this.ctx.prep(`SELECT capture FROM goal_evidence WHERE goal = ? AND id = ?`).get(goal, id) as
      { capture: string | null } | undefined;
    return row?.capture ?? null;
  }
}

// → docs/spec/review-across-parts.md#deciding

export class ReviewDecisionStore {
  constructor(private readonly ctx: StoreContext) {}

  record(input: { goal: number; decisions: string; covers: readonly string[]; reason: string }): ReviewDecision {
    const decidedAt = this.ctx.now();
    const result = this.ctx
      .prep(`INSERT INTO review_decisions (goal, decisions, covers, reason, decided_at) VALUES (?,?,?,?,?)`)
      .run(input.goal, input.decisions, JSON.stringify(input.covers), input.reason, decidedAt);
    return { id: Number(result.lastInsertRowid), ...input, covers: [...input.covers], decidedAt };
  }

  newest(goal: number): ReviewDecision | null {
    const row = this.ctx.prep(`SELECT * FROM review_decisions WHERE goal=? ORDER BY id DESC LIMIT 1`).get(goal) as
      ReviewDecisionRow | undefined;
    return row === undefined ? null : reviewDecisionFrom(row);
  }

  list(): ReviewDecision[] {
    const rows = this.ctx.prep(`SELECT * FROM review_decisions ORDER BY id ASC`).all() as ReviewDecisionRow[];
    return rows.map(reviewDecisionFrom);
  }
}
