import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { SCHEMA } from './schema.js';
import { createPrepare, systemClock, type Clock, type ReadObserver, type StoreContext } from './context.js';
import {
  dropRetiredShapes,
  dropRetiredTables,
  ensureColumns,
  rebuildTables,
  renameTables,
  tableExists,
  type ColumnMigrations,
  type RetiredShape,
} from './migrate.js';
import { POOL_COLUMNS, POOL_RETIRED_TABLES, PoolStore } from './pool.js';
import { backfillTaskDispatchKind, TaskStore, TASK_COLUMNS, TASK_REBUILDS } from './tasks.js';
import { JobStore, JOB_COLUMNS } from './jobs.js';
import { JobScheduleStore, JOB_SCHEDULE_COLUMNS } from './schedules.js';
import { PauseStore, PAUSE_COLUMNS } from './pauses.js';
import { ListenStore } from './listen.js';
import { StepInStore } from './stepIns.js';
import { GuidanceStore } from './guidance.js';
import { HandledStore } from './handled.js';
import { SupervisorStore, SUPERVISOR_COLUMNS } from './supervisor.js';
import { ReviewDecisionStore } from './reviewDecisions.js';
import { FeatureSupervisorStore, FEATURE_SUPERVISOR_COLUMNS } from './featureSupervisors.js';
import { ModuleSupervisorStore, MODULE_SUPERVISOR_COLUMNS } from './moduleSupervisors.js';
import { ShelfStore, SHELF_COLUMNS } from './shelves.js';
import { PriorityStore } from './priority.js';
import { RankingStore } from './rankings.js';
import { StandupStore } from './standups.js';
import { SIGNAL_COLUMNS, SignalStore } from './signals.js';
import { SourceReadStore } from './sourceReads.js';
import { ReadQuestionStore } from './readQuestions.js';
import { ProfileOverrideStore } from './profileOverrides.js';
import { RemedyStore } from './remedies.js';
import { McpCallStore } from './mcpCalls.js';
import { ApiErrorStore } from './apiErrors.js';
import { APP_ERROR_COLUMNS, AppErrorStore } from './appErrors.js';
import { AppErrorTicketStore } from './appErrorTickets.js';
import { APP_ERROR_TRIAGE_COLUMNS, AppErrorTriageStore } from './appErrorTriage.js';
import { LessonStore } from './lessons.js';
import { SurfaceReachStore } from './surfaceReach.js';
import { declineRetiredOutcomeRows, HumanTaskStore, HUMAN_TASK_COLUMNS, indexHumanTasksByKind } from './humanTasks.js';
import { PlanStore, PLAN_COLUMNS, settleChecksFromBeforeTheColumn } from './plans.js';
import { absorbSinglePlanStatus, backfillWholePlanParts } from './rows/planBackfills.js';
import {
  releaseValidationPlansFromBeforeTheGate,
  ValidationStore,
  VALIDATION_COLUMNS,
  VALIDATION_REBUILDS,
} from './validation.js';
import { IssueVerdictStore, ISSUE_VERDICT_COLUMNS, ISSUE_VERDICT_RENAMES } from './issueVerdicts.js';
import { ScratchStore, SCRATCH_COLUMNS } from './scratch.js';
import { RateLimitStore } from './rateLimits.js';
import { UpgradeStore } from './upgrades.js';
import { openPetsFromBeforeEggs, PetStore, PET_COLUMNS } from './pets.js';
import { TownStore } from './town.js';
import { INSTRUCTION_COLUMNS, InstructionStore } from './instructions.js';
import { AgentStore, AGENT_COLUMNS } from './agents.js';
import { AgentSpanStore } from './agentSpans.js';
import { SendBackStore } from './sendBacks.js';
import { AutonomyStore } from './autonomy.js';
import { FindingStore } from './findings.js';
import { LabelStore } from './labels.js';
import { TranscriptStore } from './transcripts.js';
import { moveTextOutOfTables, openTextFiles, textFilesRoot, type TextFiles } from './textFiles.js';
import { EscalationStore } from './escalations.js';
import { StackLandingStore } from './landings.js';
import { BranchReapStore } from './branchReaps.js';
import { ENVIRONMENT_COLUMNS, EnvironmentStore, repairPartRefGoals } from './environments.js';
import { dateInterruptionsFromBeforeTheStamp, LocalRunStore, LOCAL_RUN_COLUMNS } from './localRuns.js';
import { LocalQueueStore, LOCAL_QUEUE_COLUMNS } from './localQueue.js';
import {
  LocalValidationStore,
  LOCAL_VALIDATION_COLUMNS,
  settleTicketsFromBeforeTheColumn,
} from './localValidations.js';
import { deleteRetiredWatchProposals, WatchStore, WATCH_COLUMNS } from './watches.js';
import {
  RemoteValidationStore,
  REMOTE_VALIDATION_COLUMNS,
  REMOTE_VALIDATION_RETIRED_TABLES,
} from './remoteValidation.js';
import { PrWatchSeedStore } from './prWatchSeeds.js';
import { WorkItemLinkStore } from './workItemLinks.js';
import { ReviewWaitStore } from './reviewWaits.js';
import { PrAssignAskStore } from './prAssignAsks.js';
import { PrReviewStore, PR_REVIEW_COLUMNS } from './prReviews.js';
import { PrReviewRouteStore, PR_REVIEW_ROUTE_COLUMNS } from './prReviewRoutes.js';
import { PrReviewExternalStore } from './prReviewExternals.js';
import { PrSplitStore } from './prSplits.js';
import { InvestigationStore } from './investigations.js';
import { BotPrRiskStore } from './botPrRisks.js';
import { BotPrOutcomeStore } from './botPrOutcomes.js';
import { PrThreadReopenStore } from './prThreadReopens.js';
import { PrReplyStore } from './prReplies.js';
import { IssueCommentStore } from './issueComments.js';
import { PrThreadLabelStore, PR_THREAD_LABEL_COLUMNS } from './prThreadLabels.js';
import { PrArchiveStore } from './prArchive.js';
import { DecisionStore, DECISION_COLUMNS } from './decisions.js';
import { WorldStore } from './world.js';
import { ErrorStore } from './errors.js';
import { GraphStore, GRAPH_REBUILDS } from './graph.js';
import { BugFilingStore } from './bugFilings.js';
import { adoptFloorCompletions, RunStore, RUN_COLUMNS } from './runs.js';
import { TicketStore, TICKET_COLUMNS } from './tickets.js';
import { SequenceStore, SEQUENCE_COLUMNS } from './sequences.js';
import { PrDescriptionStore, PR_DESCRIPTION_COLUMNS } from './prDescriptions.js';
import { consumeIntentsForExistingSheets, RemoteIntentStore, REMOTE_INTENT_COLUMNS } from './remoteIntents.js';
import type { CostDelta } from '../types.js';

// → docs/spec/store.md

const REVIEW_PACK_RETIRED_TABLES: readonly string[] = ['review_packs', 'review_marks', 'review_pack_shares'];

const PREDICTION_RETIRED_TABLES: readonly string[] = ['goal_predictions', 'goal_reveals'];

const GOAL_CRITERIA_RETIRED_TABLES: readonly string[] = [
  'goal_criteria',
  'goal_criteria_alignments',
  'goal_criteria_drift',
];

const OBSTACLE_RETIRED_TABLES: readonly string[] = [
  'obstacles',
  'obstacle_keys',
  'obstacle_sightings',
  'obstacle_notices',
  'obstacle_blocks',
  'obstacle_conditions',
  'obstacle_writeups',
  'obstacle_readings',
  'obstacle_suggestions',
];

const CLAIM_FOLD_RETIRED_TABLES: readonly string[] = ['lessons'];

const EJECTION_RETIRED_TABLES: readonly string[] = ['ejections'];

const UNDROPPED_RETIRED_TABLES: readonly string[] = [
  'connector_events',
  'pr_review_intake',
  'knowledge_facts',
  'knowledge_asks',
  'knowledge_contradictions',
  'knowledge_corroborations',
  'knowledge_graduations',
  'knowledge_similarities',
];

const CLAIM_FOLD_RETIRED_SHAPES: readonly RetiredShape[] = [
  { table: 'findings', detect: (columns) => columns.includes('agent_id') && !columns.includes('subject') },
];

/** Links each goal's question passed up before the column to the feature question it was copied from. */
function linkPassedUpQuestions(db: Database.Database): void {
  db.exec(`UPDATE module_questions SET from_question = (
    SELECT f.id FROM feature_questions f
    WHERE f.feature = module_questions.feature AND f.goal = module_questions.goal
      AND f.prompt = module_questions.prompt AND f.status = 'passed_up'
      AND f.settled_at <= module_questions.created_at
    ORDER BY f.settled_at DESC, f.id DESC LIMIT 1
  ) WHERE goal IS NOT NULL AND from_question IS NULL`);
}

const COLUMN_MIGRATIONS: readonly ColumnMigrations[] = [
  AGENT_COLUMNS,
  DECISION_COLUMNS,
  HUMAN_TASK_COLUMNS,
  TASK_COLUMNS,
  PAUSE_COLUMNS,
  PLAN_COLUMNS,
  VALIDATION_COLUMNS,
  JOB_COLUMNS,
  JOB_SCHEDULE_COLUMNS,
  ISSUE_VERDICT_COLUMNS,
  RUN_COLUMNS,
  TICKET_COLUMNS,
  PET_COLUMNS,
  LOCAL_RUN_COLUMNS,
  LOCAL_QUEUE_COLUMNS,
  LOCAL_VALIDATION_COLUMNS,
  ENVIRONMENT_COLUMNS,
  WATCH_COLUMNS,
  REMOTE_VALIDATION_COLUMNS,
  REMOTE_INTENT_COLUMNS,
  PR_REVIEW_ROUTE_COLUMNS,
  PR_REVIEW_COLUMNS,
  PR_THREAD_LABEL_COLUMNS,
  SCRATCH_COLUMNS,
  SEQUENCE_COLUMNS,
  SHELF_COLUMNS,
  PR_DESCRIPTION_COLUMNS,
  APP_ERROR_COLUMNS,
  APP_ERROR_TRIAGE_COLUMNS,
  SIGNAL_COLUMNS,
  SUPERVISOR_COLUMNS,
  MODULE_SUPERVISOR_COLUMNS,
  FEATURE_SUPERVISOR_COLUMNS,
  INSTRUCTION_COLUMNS,
  POOL_COLUMNS,
];

function migrate(db: Database.Database, clock: Clock, files: StoreFiles): void {
  moveTextOutOfTables(db, files);
  renameTables(db, ISSUE_VERDICT_RENAMES);
  dropRetiredShapes(db, CLAIM_FOLD_RETIRED_SHAPES);
  dropRetiredTables(db, [
    ...POOL_RETIRED_TABLES,
    ...REMOTE_VALIDATION_RETIRED_TABLES,
    ...REVIEW_PACK_RETIRED_TABLES,
    ...PREDICTION_RETIRED_TABLES,
    ...GOAL_CRITERIA_RETIRED_TABLES,
    ...OBSTACLE_RETIRED_TABLES,
    ...CLAIM_FOLD_RETIRED_TABLES,
    ...EJECTION_RETIRED_TABLES,
    ...UNDROPPED_RETIRED_TABLES,
  ]);
  const intentsAreNew = !tableExists(db, 'remote_run_intents');
  rebuildTables(db, [...VALIDATION_REBUILDS, ...GRAPH_REBUILDS, ...TASK_REBUILDS], () => db.exec(SCHEMA));
  const addedColumns: string[] = [];
  for (const columns of COLUMN_MIGRATIONS) {
    addedColumns.push(...ensureColumns(db, columns));
  }
  indexHumanTasksByKind(db);
  if (addedColumns.includes('pets.opened_at')) openPetsFromBeforeEggs(db);
  if (addedColumns.includes('plans.feature_check')) settleChecksFromBeforeTheColumn(db, clock());
  if (addedColumns.includes('validation_plans.released_at')) releaseValidationPlansFromBeforeTheGate(db);
  if (addedColumns.includes('local_runs.interrupted_at')) dateInterruptionsFromBeforeTheStamp(db, clock());
  if (addedColumns.includes('local_validations.fix_ticket_ref')) settleTicketsFromBeforeTheColumn(db);
  if (addedColumns.includes('module_questions.from_question')) linkPassedUpQuestions(db);
  deleteRetiredWatchProposals(db);
  if (intentsAreNew)
    consumeIntentsForExistingSheets(
      db,
      clock(),
      db.prepare(`SELECT goal_ref, environment FROM remote_sheets`).all() as {
        goal_ref: string;
        environment: string;
      }[],
    );
  // The watch's signals and measures were sheet rows once; nothing writes one now, so this is a no-op
  // after the first boot. → docs/spec/remote-validation.md#the-watch-is-not-on-the-sheet
  db.exec(`DELETE FROM remote_sheet_rows WHERE kind IN ('signal', 'measure');
           DELETE FROM remote_readings WHERE row_id LIKE 'watch:%';`);
  adoptFloorCompletions(db);
  absorbSinglePlanStatus(db);
  declineRetiredOutcomeRows(db, clock());
  backfillWholePlanParts(db, clock());
  backfillTaskDispatchKind(db);
  repairPartRefGoals(db);
}

interface StoreFiles {
  transcripts: TextFiles;
  prompts: TextFiles;
  prototypes: TextFiles;
  pictures: TextFiles;
}

function openContext(
  dbPath: string,
  clock: Clock,
  reads: ReadObserver | undefined,
): { ctx: StoreContext; files: StoreFiles } {
  const root = textFilesRoot(dbPath);
  const files = {
    transcripts: openTextFiles(root, 'transcripts'),
    prompts: openTextFiles(root, 'task-prompts'),
    prototypes: openTextFiles(root, 'plan-prototypes'),
    pictures: openTextFiles(root, 'plan-pictures'),
  };
  const db = openDatabase(dbPath);
  migrate(db, clock, files);
  if (dbPath !== ':memory:' && db.pragma('auto_vacuum', { simple: true }) !== AUTO_VACUUM_INCREMENTAL)
    db.exec('VACUUM');
  return { ctx: { db, now: clock, prep: createPrepare(db, reads) }, files };
}

export class Store {
  private readonly ctx: StoreContext;
  readonly tasks: TaskStore;
  readonly jobs: JobStore;
  readonly schedules: JobScheduleStore;
  readonly priority: PriorityStore;
  readonly rankings: RankingStore;
  readonly standups: StandupStore;
  readonly signals: SignalStore;
  readonly reads: SourceReadStore;
  readonly readQuestions: ReadQuestionStore;
  readonly pauses: PauseStore;
  readonly listen: ListenStore;
  readonly handled: HandledStore;
  readonly supervisor: SupervisorStore;
  readonly features: FeatureSupervisorStore;
  readonly modules: ModuleSupervisorStore;
  readonly shelves: ShelfStore;
  readonly profileOverrides: ProfileOverrideStore;
  readonly remedies: RemedyStore;
  readonly mcpCalls: McpCallStore;
  readonly apiErrors: ApiErrorStore;
  readonly appErrors: AppErrorStore;
  readonly appErrorTickets: AppErrorTicketStore;
  readonly appErrorTriage: AppErrorTriageStore;
  readonly lessons: LessonStore;
  readonly surfaceReach: SurfaceReachStore;
  readonly humanTasks: HumanTaskStore;
  readonly plans: PlanStore;
  readonly validation: ValidationStore;
  readonly verdicts: IssueVerdictStore;
  readonly instructions: InstructionStore;
  readonly scratch: ScratchStore;
  readonly rateLimits: RateLimitStore;
  readonly agents: AgentStore;
  readonly agentSpans: AgentSpanStore;
  readonly sendBacks: SendBackStore;
  readonly findings: FindingStore;
  readonly labels: LabelStore;
  readonly transcripts: TranscriptStore;
  readonly escalations: EscalationStore;
  readonly landings: StackLandingStore;
  readonly branchReaps: BranchReapStore;
  readonly environments: EnvironmentStore;
  readonly watches: WatchStore;
  readonly remoteValidation: RemoteValidationStore;
  readonly remoteIntents: RemoteIntentStore;
  readonly localRuns: LocalRunStore;
  readonly localValidations: LocalValidationStore;
  readonly localQueue: LocalQueueStore;
  readonly prWatchSeeds: PrWatchSeedStore;
  readonly workItemLinks: WorkItemLinkStore;
  readonly reviewWaits: ReviewWaitStore;
  readonly prAssignAsks: PrAssignAskStore;
  readonly prReviews: PrReviewStore;
  readonly prReviewRoutes: PrReviewRouteStore;
  readonly prReviewExternals: PrReviewExternalStore;
  readonly prSplits: PrSplitStore;
  readonly investigations: InvestigationStore;
  readonly botPrRisks: BotPrRiskStore;
  readonly botPrOutcomes: BotPrOutcomeStore;
  readonly threadReopens: PrThreadReopenStore;
  readonly prReplies: PrReplyStore;
  readonly issueComments: IssueCommentStore;
  readonly prThreadLabels: PrThreadLabelStore;
  readonly prArchive: PrArchiveStore;
  readonly decisions: DecisionStore;
  readonly world: WorldStore;
  readonly errors: ErrorStore;
  readonly graph: GraphStore;
  readonly bugFilings: BugFilingStore;
  readonly runs: RunStore;
  readonly tickets: TicketStore;
  readonly sequences: SequenceStore;
  readonly prDescriptions: PrDescriptionStore;
  readonly upgrades: UpgradeStore;
  readonly pets: PetStore;
  readonly pool: PoolStore;

  constructor(dbPath: string, clock: Clock = systemClock, reads?: ReadObserver) {
    const { ctx, files } = openContext(dbPath, clock, reads);
    this.ctx = ctx;
    this.tasks = new TaskStore(ctx, files.prompts);
    this.jobs = new JobStore(ctx);
    this.schedules = new JobScheduleStore(ctx);
    this.priority = new PriorityStore(ctx);
    this.rankings = new RankingStore(ctx);
    this.standups = new StandupStore(ctx);
    this.signals = new SignalStore(ctx);
    this.reads = new SourceReadStore(ctx);
    this.readQuestions = new ReadQuestionStore(ctx);
    this.pauses = new PauseStore(ctx);
    this.listen = new ListenStore(ctx);
    this.handled = new HandledStore(ctx);
    this.supervisor = new SupervisorStore(ctx);
    this.features = new FeatureSupervisorStore(ctx);
    this.modules = new ModuleSupervisorStore(ctx);
    this.shelves = new ShelfStore(ctx);
    this.profileOverrides = new ProfileOverrideStore(ctx);
    this.pool = new PoolStore(ctx);
    this.remedies = new RemedyStore(ctx);
    this.mcpCalls = new McpCallStore(ctx);
    this.apiErrors = new ApiErrorStore(ctx);
    this.appErrors = new AppErrorStore(ctx);
    this.appErrorTickets = new AppErrorTicketStore(ctx);
    this.appErrorTriage = new AppErrorTriageStore(ctx);
    this.lessons = new LessonStore(ctx);
    this.surfaceReach = new SurfaceReachStore(ctx);
    this.humanTasks = new HumanTaskStore(ctx);
    this.plans = new PlanStore(ctx, files.prototypes, files.pictures);
    this.validation = new ValidationStore(ctx);
    this.verdicts = new IssueVerdictStore(ctx);
    this.instructions = new InstructionStore(ctx);
    this.scratch = new ScratchStore(ctx);
    this.rateLimits = new RateLimitStore(ctx);
    this.agentSpans = new AgentSpanStore(ctx);
    this.sendBacks = new SendBackStore(ctx);
    this.findings = new FindingStore(ctx);
    this.labels = new LabelStore(ctx);
    this.agents = new AgentStore(ctx);
    this.transcripts = new TranscriptStore(files.transcripts);
    this.escalations = new EscalationStore(ctx);
    this.landings = new StackLandingStore(ctx);
    this.branchReaps = new BranchReapStore(ctx);
    this.environments = new EnvironmentStore(ctx);
    this.watches = new WatchStore(ctx);
    this.remoteValidation = new RemoteValidationStore(ctx);
    this.remoteIntents = new RemoteIntentStore(ctx);
    this.localRuns = new LocalRunStore(ctx);
    this.localValidations = new LocalValidationStore(ctx);
    this.localQueue = new LocalQueueStore(ctx);
    this.prWatchSeeds = new PrWatchSeedStore(ctx);
    this.workItemLinks = new WorkItemLinkStore(ctx);
    this.reviewWaits = new ReviewWaitStore(ctx);
    this.prAssignAsks = new PrAssignAskStore(ctx);
    this.prReviews = new PrReviewStore(ctx);
    this.prReviewRoutes = new PrReviewRouteStore(ctx);
    this.prReviewExternals = new PrReviewExternalStore(ctx);
    this.prSplits = new PrSplitStore(ctx);
    this.investigations = new InvestigationStore(ctx);
    this.botPrRisks = new BotPrRiskStore(ctx);
    this.botPrOutcomes = new BotPrOutcomeStore(ctx);
    this.threadReopens = new PrThreadReopenStore(ctx);
    this.prReplies = new PrReplyStore(ctx);
    this.issueComments = new IssueCommentStore(ctx);
    this.prThreadLabels = new PrThreadLabelStore(ctx);
    this.prArchive = new PrArchiveStore(ctx);
    this.decisions = new DecisionStore(ctx);
    this.world = new WorldStore(ctx);
    this.errors = new ErrorStore(ctx);
    this.graph = new GraphStore(ctx);
    this.bugFilings = new BugFilingStore(ctx);
    this.runs = new RunStore(ctx);
    this.tickets = new TicketStore(ctx);
    this.sequences = new SequenceStore(ctx);
    this.prDescriptions = new PrDescriptionStore(ctx);
    this.upgrades = new UpgradeStore(ctx);
    this.pets = new PetStore(ctx);
  }

  /** Robot Town's own record. → docs/spec/robot-town.md#what-is-stored */
  get town(): TownStore {
    return new TownStore(this.ctx);
  }

  /** The sign-off switches and what they let through. → docs/spec/autonomy.md#the-record */
  get autonomy(): AutonomyStore {
    return new AutonomyStore(this.ctx);
  }

  /** Each goal's decisions on the review across its pull requests. → docs/spec/review-across-parts.md */
  get reviewDecisions(): ReviewDecisionStore {
    return new ReviewDecisionStore(this.ctx);
  }

  /** What supervisors told the work under them, and what it rests on. → docs/spec/guidance.md#the-record */
  get guidance(): GuidanceStore {
    return new GuidanceStore(this.ctx);
  }

  /** Each time the operator had to step in. → docs/spec/step-ins.md#the-record */
  get stepIns(): StepInStore {
    return new StepInStore(this.ctx);
  }

  private get db(): Database.Database {
    return this.ctx.db;
  }

  get open(): boolean {
    return this.db.open;
  }

  close(): void {
    this.transcripts.flushAll();
    this.db.close();
  }

  reclaimFreePages(pages: number): number {
    if (this.db.pragma('auto_vacuum', { simple: true }) !== AUTO_VACUUM_INCREMENTAL) return 0;
    this.db.exec(`PRAGMA incremental_vacuum(${String(Math.max(1, Math.floor(pages)))})`);
    return this.db.pragma('freelist_count', { simple: true }) as number;
  }

  sumUsageCostSince(sinceIso: string): number {
    return (
      this.agents.sumUsageCostSince(sinceIso) +
      this.localRuns.sumLocalRunCostSince(sinceIso) +
      this.supervisor.sumWakeCostSince(sinceIso)
    );
  }
  listCostDeltasSince(sinceIso: string): CostDelta[] {
    return [
      ...this.agents.listUsageEventsSince(sinceIso).map((e) => ({ costUsd: e.costUsd, at: e.at })),
      ...this.localRuns.listLocalRunCostDeltasSince(sinceIso),
      ...this.supervisor
        .listWakesSince(sinceIso)
        .flatMap((w) => (w.costUsd === null ? [] : [{ costUsd: w.costUsd, at: w.startedAt }])),
    ].sort((a, b) => a.at.localeCompare(b.at));
  }
}

const AUTO_VACUUM_INCREMENTAL = 2;
const CACHE_KIB = 64 * 1024;
const MMAP_BYTES = 256 * 1024 * 1024;

function openDatabase(dbPath: string): Database.Database {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('auto_vacuum = INCREMENTAL');
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma(`cache_size = -${String(CACHE_KIB)}`);
  db.pragma(`mmap_size = ${String(MMAP_BYTES)}`);
  db.pragma('temp_store = MEMORY');
  db.pragma('foreign_keys = ON');
  return db;
}
