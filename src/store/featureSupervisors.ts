import type { FeatureBrief, FeatureQuestion, FeatureQuestionStatus, FeatureReviewStatus, WorkerAsk } from '../types.js';
import type { StoreContext } from './context.js';
import type { ColumnMigrations } from './migrate.js';

// → docs/spec/feature-supervisor.md

export const FEATURE_SUPERVISOR_COLUMNS: ColumnMigrations = {
  feature_questions: {
    situation: 'TEXT',
    expected: 'TEXT',
    operator_only: 'INTEGER',
    recommend_why: 'TEXT',
    worker: 'TEXT',
    worker_agent: 'TEXT',
    worker_open: 'INTEGER',
    worker_answer: 'TEXT',
  },
};

const SELECT_BRIEF = `SELECT goal, feature, status, brief, waits_on AS waitsOn, at FROM feature_briefs`;

interface QuestionRow {
  id: number;
  feature: number;
  goal: number;
  prompt: string;
  options: string | null;
  recommend: string | null;
  reason: string;
  status: FeatureQuestionStatus;
  answer: string | null;
  escalation_id: string | null;
  created_at: string;
  settled_at: string | null;
  situation: string | null;
  expected: string | null;
  operator_only: number | null;
  recommend_why: string | null;
  worker: string | null;
}

function questionFrom(row: QuestionRow): FeatureQuestion {
  return {
    id: row.id,
    feature: row.feature,
    goal: row.goal,
    prompt: row.prompt,
    options: row.options === null ? null : (JSON.parse(row.options) as string[]),
    recommend: row.recommend,
    recommendWhy: row.recommend_why ?? null,
    reason: row.reason,
    situation: row.situation ?? null,
    expected: row.expected ?? null,
    operatorOnly: row.operator_only === 1,
    status: row.status,
    answer: row.answer,
    escalationId: row.escalation_id,
    createdAt: row.created_at,
    settledAt: row.settled_at,
    worker: row.worker === null ? null : (JSON.parse(row.worker) as WorkerAsk),
  };
}

interface AskInput {
  feature: number;
  goal: number;
  prompt: string;
  options: string[] | null;
  recommend: string | null;
  recommendWhy?: string | null;
  reason: string;
  situation?: string | null;
  expected?: string | null;
  operatorOnly?: boolean;
  worker?: WorkerAsk;
}

export class FeatureSupervisorStore {
  constructor(private readonly ctx: StoreContext) {}

  isFeature(goal: number): boolean {
    return this.ctx.prep(`SELECT 1 FROM feature_supervisors WHERE feature = ?`).get(goal) !== undefined;
  }

  /** Marks a supervisor row as a feature's. The caller first checks the row is not already some goal's own. */
  mark(feature: number): void {
    this.ctx
      .prep(`INSERT INTO feature_supervisors (feature, created_at) VALUES (?, ?) ON CONFLICT(feature) DO NOTHING`)
      .run(feature, this.ctx.now());
  }

  features(): number[] {
    return (
      this.ctx.prep(`SELECT feature FROM feature_supervisors ORDER BY feature`).all() as { feature: number }[]
    ).map((r) => r.feature);
  }

  /** The feature a goal belongs to as last answered: undefined where never asked, null where it has none. */
  featureOf(goal: number): { feature: number | null; askedAt: string } | undefined {
    const row = this.ctx.prep(`SELECT feature, asked_at FROM feature_goals WHERE goal = ?`).get(goal) as
      { feature: number | null; asked_at: string } | undefined;
    return row === undefined ? undefined : { feature: row.feature, askedAt: row.asked_at };
  }

  /** Records the answer; true where it changed what was held. */
  setFeatureOf(goal: number, feature: number | null): boolean {
    const before = this.featureOf(goal);
    this.ctx
      .prep(
        `INSERT INTO feature_goals (goal, feature, asked_at) VALUES (?, ?, ?)
         ON CONFLICT(goal) DO UPDATE SET feature = excluded.feature, asked_at = excluded.asked_at`,
      )
      .run(goal, feature, this.ctx.now());
    return before?.feature !== feature;
  }

  goalsOf(feature: number): number[] {
    return (
      this.ctx.prep(`SELECT goal FROM feature_goals WHERE feature = ? ORDER BY goal`).all(feature) as { goal: number }[]
    ).map((r) => r.goal);
  }

  setBrief(goal: number, brief: Omit<FeatureBrief, 'goal' | 'at'>): void {
    this.ctx
      .prep(
        `INSERT INTO feature_briefs (goal, feature, status, brief, waits_on, at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(goal) DO UPDATE SET feature = excluded.feature, status = excluded.status,
           brief = excluded.brief, waits_on = excluded.waits_on, at = excluded.at`,
      )
      .run(goal, brief.feature, brief.status, brief.brief, brief.waitsOn, this.ctx.now());
  }

  briefOf(goal: number): FeatureBrief | null {
    const row = this.ctx.prep(`${SELECT_BRIEF} WHERE goal = ?`).get(goal) as FeatureBrief | undefined;
    return row ?? null;
  }

  /** The goals still to be briefed, of one feature or of all. */
  openBriefs(feature: number | null = null): FeatureBrief[] {
    return this.ctx
      .prep(`${SELECT_BRIEF} WHERE status IN ('due', 'waiting') AND (? IS NULL OR feature = ?) ORDER BY goal`)
      .all(feature, feature) as FeatureBrief[];
  }

  ask(input: AskInput): FeatureQuestion {
    const row = this.ctx
      .prep(
        `INSERT INTO feature_questions (feature, goal, prompt, options, recommend, reason, situation, expected, operator_only, created_at, recommend_why, worker, worker_agent, worker_open)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(
        input.feature,
        input.goal,
        input.prompt,
        input.options === null ? null : JSON.stringify(input.options),
        input.recommend,
        input.reason,
        input.situation ?? null,
        input.expected ?? null,
        input.operatorOnly === true ? 1 : null,
        this.ctx.now(),
        input.recommendWhy ?? null,
        input.worker === undefined ? null : JSON.stringify(input.worker),
        input.worker?.kind === 'ask' ? input.worker.agentId : null,
        input.worker === undefined ? null : 1,
      ) as QuestionRow;
    return questionFrom(row);
  }

  question(id: number): FeatureQuestion | null {
    const row = this.ctx.prep(`SELECT * FROM feature_questions WHERE id = ?`).get(id) as QuestionRow | undefined;
    return row === undefined ? null : questionFrom(row);
  }

  openQuestions(feature: number): FeatureQuestion[] {
    return (
      this.ctx
        .prep(`SELECT * FROM feature_questions WHERE feature = ? AND status = 'open' ORDER BY id`)
        .all(feature) as QuestionRow[]
    ).map(questionFrom);
  }

  /** What the goal's own supervisor waits on; its agents' questions are not its own. */
  openQuestionsOfGoal(goal: number): FeatureQuestion[] {
    return (
      this.ctx
        .prep(`SELECT * FROM feature_questions WHERE goal = ? AND status = 'open' AND worker IS NULL ORDER BY id`)
        .all(goal) as QuestionRow[]
    ).map(questionFrom);
  }

  /** Newest first, settled or not; with `key`, only those it asked or was asked. */
  recentQuestions(limit: number, key: number | null = null): FeatureQuestion[] {
    const rows =
      key === null
        ? this.ctx.prep(`SELECT * FROM feature_questions ORDER BY id DESC LIMIT ?`).all(limit)
        : this.ctx
            .prep(`SELECT * FROM feature_questions WHERE goal = ? OR feature = ? ORDER BY id DESC LIMIT ?`)
            .all(key, key, limit);
    return (rows as QuestionRow[]).map(questionFrom);
  }

  /** Every goal placed under a feature that has a supervisor. */
  goalsUnderFeatures(): number[] {
    return (
      this.ctx
        .prep(`SELECT goal FROM feature_goals WHERE feature IN (SELECT feature FROM feature_supervisors)`)
        .all() as { goal: number }[]
    ).map((r) => r.goal);
  }

  /** Keeps a ruling a feature settled, which the plan's own column loses on a replan. */
  recordRuling(planId: string, which: 'review' | 'check', status: FeatureReviewStatus): void {
    this.ctx
      .prep(`INSERT INTO feature_rulings (plan_id, which, status, at) VALUES (?, ?, ?, ?)`)
      .run(planId, which, status, this.ctx.now());
  }

  /** Every ruling a feature settled on a plan or its whole since `since`, oldest first. */
  rulingsSince(since: string): { which: 'review' | 'check'; status: FeatureReviewStatus; at: string }[] {
    return this.ctx.prep(`SELECT which, status, at FROM feature_rulings WHERE at >= ? ORDER BY id`).all(since) as {
      which: 'review' | 'check';
      status: FeatureReviewStatus;
      at: string;
    }[];
  }

  /** Every question asked since `since`, oldest first. */
  questionsSince(since: string): FeatureQuestion[] {
    return (
      this.ctx.prep(`SELECT * FROM feature_questions WHERE created_at >= ? ORDER BY id`).all(since) as QuestionRow[]
    ).map(questionFrom);
  }

  allOpenQuestions(): FeatureQuestion[] {
    return (
      this.ctx.prep(`SELECT * FROM feature_questions WHERE status = 'open' ORDER BY id`).all() as QuestionRow[]
    ).map(questionFrom);
  }

  /** Every agent's question or block that no supervisor has answered and the operator has not been asked. */
  openWorkerQuestions(): FeatureQuestion[] {
    return (
      this.ctx.prep(`SELECT * FROM feature_questions WHERE worker_open = 1 ORDER BY id`).all() as QuestionRow[]
    ).map(questionFrom);
  }

  openQuestionOfAgent(agentId: string): FeatureQuestion | null {
    const row = this.ctx
      .prep(`SELECT * FROM feature_questions WHERE worker_agent = ? AND worker_open = 1 ORDER BY id DESC LIMIT 1`)
      .get(agentId) as QuestionRow | undefined;
    return row === undefined ? null : questionFrom(row);
  }

  /** Closes an agent's question; false where it was already closed. */
  closeWorker(id: number, answer: string | null): boolean {
    return (
      this.ctx
        .prep(
          `UPDATE feature_questions SET worker_open = 0, worker_answer = ?, settled_at = ?
           WHERE id = ? AND worker_open = 1`,
        )
        .run(answer, this.ctx.now(), id).changes > 0
    );
  }

  /** What an agent was last told since `since`, so one that was down when it was said still hears it. */
  workerAnswerSince(agentId: string, since: string): string | null {
    const row = this.ctx
      .prep(
        `SELECT worker_answer AS answer FROM feature_questions
         WHERE worker_agent = ? AND worker_answer IS NOT NULL AND settled_at >= ? ORDER BY id DESC LIMIT 1`,
      )
      .get(agentId, since) as { answer: string } | undefined;
    return row?.answer ?? null;
  }

  /** A second agent concluded the same goal blocked while the first block waits. */
  restateWorker(id: number, prompt: string, situation: string, worker: WorkerAsk): void {
    this.ctx
      .prep(`UPDATE feature_questions SET prompt = ?, situation = ?, worker = ? WHERE id = ?`)
      .run(prompt, situation, JSON.stringify(worker), id);
  }

  /** Settles an open question; false where it was already settled. */
  settle(
    id: number,
    status: Exclude<FeatureQuestionStatus, 'open'>,
    answer: string | null,
    escalationId: string | null,
  ): boolean {
    return (
      this.ctx
        .prep(
          `UPDATE feature_questions SET status = ?, answer = ?, escalation_id = ?, settled_at = ?
           WHERE id = ? AND status = 'open'`,
        )
        .run(status, answer, escalationId, this.ctx.now(), id).changes > 0
    );
  }
}
