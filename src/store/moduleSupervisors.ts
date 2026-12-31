import type { ModuleQuestion, ModuleQuestionStatus, SupervisedModule } from '../types.js';
import type { StoreContext } from './context.js';
import type { ColumnMigrations } from './migrate.js';

// → docs/spec/module-supervisor.md

export const MODULE_SUPERVISOR_COLUMNS: ColumnMigrations = {
  module_questions: {
    gap_label: 'TEXT',
    gap_line: 'TEXT',
    gap_source: 'TEXT',
    from_question: 'INTEGER',
    situation: 'TEXT',
    expected: 'TEXT',
    recommend_why: 'TEXT',
    from_worker: 'INTEGER',
  },
};

interface ModuleRow {
  id: number;
  name: string;
  doc: string;
  created_at: string;
}

interface QuestionRow {
  id: number;
  module: number;
  feature: number;
  goal: number | null;
  prompt: string;
  options: string | null;
  recommend: string | null;
  reason: string;
  note: string | null;
  status: ModuleQuestionStatus;
  answer: string | null;
  escalation_id: string | null;
  created_at: string;
  settled_at: string | null;
  gap_label: string | null;
  gap_line: string | null;
  gap_source: string | null;
  from_question: number | null;
  situation: string | null;
  expected: string | null;
  recommend_why: string | null;
  from_worker: number | null;
}

function moduleFrom(row: ModuleRow): SupervisedModule {
  return { id: row.id, name: row.name, doc: row.doc, createdAt: row.created_at };
}

function questionFrom(row: QuestionRow): ModuleQuestion {
  return {
    id: row.id,
    module: row.module,
    feature: row.feature,
    goal: row.goal,
    prompt: row.prompt,
    options: row.options === null ? null : (JSON.parse(row.options) as string[]),
    recommend: row.recommend,
    recommendWhy: row.recommend_why ?? null,
    reason: row.reason,
    note: row.note,
    situation: row.situation ?? null,
    expected: row.expected ?? null,
    status: row.status,
    answer: row.answer,
    escalationId: row.escalation_id,
    createdAt: row.created_at,
    settledAt: row.settled_at,
    gap:
      row.gap_label === null || row.gap_line === null
        ? null
        : { label: row.gap_label, line: row.gap_line, source: row.gap_source },
    fromWorker: row.from_worker === 1,
    fromQuestion: row.from_question,
  };
}

interface AskInput {
  module: number;
  feature: number;
  goal: number | null;
  prompt: string;
  options: string[] | null;
  recommend: string | null;
  recommendWhy?: string | null;
  reason: string;
  note: string | null;
  gap?: { label: string; line: string; source: string | null } | null;
  fromQuestion?: number | null;
  /** Asked by a worker, so no supervisor waits on it. */
  fromWorker?: boolean;
  situation?: string | null;
  expected?: string | null;
}

export class ModuleSupervisorStore {
  constructor(private readonly ctx: StoreContext) {}

  /** The module of this name, recorded or updated to this document; `created` where it is new. */
  upsert(name: string, doc: string): { module: SupervisedModule; created: boolean } {
    const before = this.byName(name);
    if (before !== null && before.doc === doc) return { module: before, created: false };
    const row = this.ctx
      .prep(
        `INSERT INTO modules (name, doc, created_at) VALUES (?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET doc = excluded.doc RETURNING *`,
      )
      .get(name, doc, this.ctx.now()) as ModuleRow;
    return { module: moduleFrom(row), created: before === null };
  }

  byName(name: string): SupervisedModule | null {
    const row = this.ctx.prep(`SELECT * FROM modules WHERE name = ?`).get(name) as ModuleRow | undefined;
    return row === undefined ? null : moduleFrom(row);
  }

  get(id: number): SupervisedModule | null {
    const row = this.ctx.prep(`SELECT * FROM modules WHERE id = ?`).get(id) as ModuleRow | undefined;
    return row === undefined ? null : moduleFrom(row);
  }

  list(): SupervisedModule[] {
    return (this.ctx.prep(`SELECT * FROM modules ORDER BY id`).all() as ModuleRow[]).map(moduleFrom);
  }

  /** The module a feature belongs to as last answered: undefined where never asked, null where it has none. */
  moduleOf(feature: number): { module: number | null; askedAt: string } | undefined {
    const row = this.ctx.prep(`SELECT module, asked_at FROM module_features WHERE feature = ?`).get(feature) as
      { module: number | null; asked_at: string } | undefined;
    return row === undefined ? undefined : { module: row.module, askedAt: row.asked_at };
  }

  /** Records the answer; true where it changed what was held. */
  setModuleOf(feature: number, module: number | null): boolean {
    const before = this.moduleOf(feature);
    this.ctx
      .prep(
        `INSERT INTO module_features (feature, module, asked_at) VALUES (?, ?, ?)
         ON CONFLICT(feature) DO UPDATE SET module = excluded.module, asked_at = excluded.asked_at`,
      )
      .run(feature, module, this.ctx.now());
    return before?.module !== module;
  }

  /** The module a goal with no Feature was placed in, by name, as last answered: undefined where never asked, null where none. */
  goalModuleOf(goal: number): { module: string | null; askedAt: string } | undefined {
    const row = this.ctx.prep(`SELECT module, asked_at FROM module_goals WHERE goal = ?`).get(goal) as
      { module: string | null; asked_at: string } | undefined;
    return row === undefined ? undefined : { module: row.module, askedAt: row.asked_at };
  }

  /** Every goal with no Feature placed in a module, by name. */
  placedGoals(): { goal: number; module: string }[] {
    return this.ctx.prep(`SELECT goal, module FROM module_goals WHERE module IS NOT NULL ORDER BY goal`).all() as {
      goal: number;
      module: string;
    }[];
  }

  setGoalModuleOf(goal: number, module: string | null): void {
    this.ctx
      .prep(
        `INSERT INTO module_goals (goal, module, asked_at) VALUES (?, ?, ?)
         ON CONFLICT(goal) DO UPDATE SET module = excluded.module, asked_at = excluded.asked_at`,
      )
      .run(goal, module, this.ctx.now());
  }

  featuresOf(module: number): number[] {
    return (
      this.ctx.prep(`SELECT feature FROM module_features WHERE module = ? ORDER BY feature`).all(module) as {
        feature: number;
      }[]
    ).map((r) => r.feature);
  }

  ask(input: AskInput): ModuleQuestion {
    const row = this.ctx
      .prep(
        `INSERT INTO module_questions (module, feature, goal, prompt, options, recommend, reason, note, created_at, gap_label, gap_line, gap_source, from_question, situation, expected, recommend_why, from_worker)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(
        input.module,
        input.feature,
        input.goal,
        input.prompt,
        input.options === null ? null : JSON.stringify(input.options),
        input.recommend,
        input.reason,
        input.note,
        this.ctx.now(),
        input.gap?.label ?? null,
        input.gap?.line ?? null,
        input.gap?.source ?? null,
        input.fromQuestion ?? null,
        input.situation ?? null,
        input.expected ?? null,
        input.recommendWhy ?? null,
        input.fromWorker === true ? 1 : null,
      ) as QuestionRow;
    return questionFrom(row);
  }

  question(id: number): ModuleQuestion | null {
    const row = this.ctx.prep(`SELECT * FROM module_questions WHERE id = ?`).get(id) as QuestionRow | undefined;
    return row === undefined ? null : questionFrom(row);
  }

  openQuestions(module: number): ModuleQuestion[] {
    return (
      this.ctx
        .prep(`SELECT * FROM module_questions WHERE module = ? AND status = 'open' ORDER BY id`)
        .all(module) as QuestionRow[]
    ).map(questionFrom);
  }

  /** The open questions a supervisor is waiting on: a goal's passed up, or a feature's own. */
  openQuestionsAsking(goal: number): ModuleQuestion[] {
    return (
      this.ctx
        .prep(
          `SELECT * FROM module_questions WHERE status = 'open'
           AND (goal = ? OR (goal IS NULL AND feature = ?))
           AND from_worker IS NULL ORDER BY id`,
        )
        .all(goal, goal) as QuestionRow[]
    ).map(questionFrom);
  }

  /** The open question a goal's question was passed up as. */
  openFrom(fromQuestion: number): ModuleQuestion | null {
    const row = this.ctx
      .prep(`SELECT * FROM module_questions WHERE from_question = ? AND status = 'open'`)
      .get(fromQuestion) as QuestionRow | undefined;
    return row === undefined ? null : questionFrom(row);
  }

  restate(id: number, prompt: string, situation: string): void {
    this.ctx.prep(`UPDATE module_questions SET prompt = ?, situation = ? WHERE id = ?`).run(prompt, situation, id);
  }

  /** Newest first, settled or not; with `key`, only those the supervisor of that key asked, passed up or was asked. */
  recentQuestions(limit: number, key: number | null = null): ModuleQuestion[] {
    const rows =
      key === null
        ? this.ctx.prep(`SELECT * FROM module_questions ORDER BY id DESC LIMIT ?`).all(limit)
        : this.ctx
            .prep(`SELECT * FROM module_questions WHERE goal = ? OR feature = ? OR module = ? ORDER BY id DESC LIMIT ?`)
            .all(key, key, -key, limit);
    return (rows as QuestionRow[]).map(questionFrom);
  }

  allOpenQuestions(): ModuleQuestion[] {
    return (
      this.ctx.prep(`SELECT * FROM module_questions WHERE status = 'open' ORDER BY id`).all() as QuestionRow[]
    ).map(questionFrom);
  }

  /** Settles an open question; false where it was already settled. */
  settle(
    id: number,
    status: Exclude<ModuleQuestionStatus, 'open'>,
    answer: string | null,
    escalationId: string | null,
  ): boolean {
    return (
      this.ctx
        .prep(
          `UPDATE module_questions SET status = ?, answer = ?, escalation_id = ?, settled_at = ?
           WHERE id = ? AND status = 'open'`,
        )
        .run(status, answer, escalationId, this.ctx.now(), id).changes > 0
    );
  }
}
