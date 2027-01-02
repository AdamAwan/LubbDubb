// → docs/spec/store.md

import { TASKS_SCHEMA } from './schema/tasks.js';
import { JOBS_SCHEMA } from './schema/jobs.js';
import { SCHEDULES_SCHEMA } from './schema/schedules.js';
import { PRIORITY_SCHEMA } from './schema/priority.js';
import { RANKINGS_SCHEMA } from './schema/rankings.js';
import { PROFILE_OVERRIDES_SCHEMA } from './schema/profileOverrides.js';
import { PAUSES_SCHEMA } from './schema/pauses.js';
import { AGENTS_SCHEMA } from './schema/agents.js';
import { REMEDIES_SCHEMA } from './schema/remedies.js';
import { HUMAN_TASKS_SCHEMA } from './schema/humanTasks.js';
import { ISSUE_VERDICTS_SCHEMA } from './schema/issueVerdicts.js';
import { INSTRUCTIONS_SCHEMA } from './schema/instructions.js';
import { SCRATCH_SCHEMA } from './schema/scratch.js';
import { PLANS_SCHEMA } from './schema/plans.js';
import { ESCALATIONS_SCHEMA } from './schema/escalations.js';
import { LANDINGS_SCHEMA } from './schema/landings.js';
import { BRANCH_REAPS_SCHEMA } from './schema/branchReaps.js';
import { ENVIRONMENTS_SCHEMA } from './schema/environments.js';
import { WATCHES_SCHEMA } from './schema/watches.js';
import { REMOTE_VALIDATION_SCHEMA } from './schema/remoteValidation.js';
import { REMOTE_INTENTS_SCHEMA } from './schema/remoteIntents.js';
import { PR_WATCH_SEEDS_SCHEMA } from './schema/prWatchSeeds.js';
import { WORK_ITEM_LINKS_SCHEMA } from './schema/workItemLinks.js';
import { REVIEW_WAITS_SCHEMA } from './schema/reviewWaits.js';
import { PR_ASSIGN_ASKS_SCHEMA } from './schema/prAssignAsks.js';
import { PR_REVIEWS_SCHEMA } from './schema/prReviews.js';
import { PR_REVIEW_ROUTES_SCHEMA } from './schema/prReviewRoutes.js';
import { PR_SPLITS_SCHEMA } from './schema/prSplits.js';
import { PR_REVIEW_EXTERNALS_SCHEMA } from './schema/prReviewExternals.js';
import { PR_THREAD_REOPENS_SCHEMA } from './schema/prThreadReopens.js';
import { PR_REPLIES_SCHEMA } from './schema/prReplies.js';
import { ISSUE_COMMENTS_SCHEMA } from './schema/issueComments.js';
import { PR_THREAD_LABELS_SCHEMA } from './schema/prThreadLabels.js';
import { PR_ARCHIVE_SCHEMA } from './schema/prArchive.js';
import { DECISIONS_SCHEMA } from './schema/decisions.js';
import { WORLD_SCHEMA } from './schema/world.js';
import { ERRORS_SCHEMA } from './schema/errors.js';
import { GRAPH_SCHEMA } from './schema/graph.js';
import { BUG_FILINGS_SCHEMA } from './schema/bugFilings.js';
import { RUN_SCHEMA } from './schema/runs.js';
import { VALIDATION_SCHEMA } from './schema/validation.js';
import { TICKETS_SCHEMA } from './schema/tickets.js';
import { SEQUENCES_SCHEMA } from './schema/sequences.js';
import { UPGRADES_SCHEMA } from './schema/upgrades.js';
import { PETS_SCHEMA } from './schema/pets.js';
import { TOWN_SCHEMA } from './schema/town.js';
import { LOCAL_RUNS_SCHEMA } from './schema/localRuns.js';
import { SURFACE_REACH_SCHEMA } from './schema/surfaceReach.js';
import { API_ERRORS_SCHEMA } from './schema/apiErrors.js';
import { MCP_CALLS_SCHEMA } from './schema/mcpCalls.js';
import { POOL_SCHEMA } from './schema/pool.js';
import { LOCAL_VALIDATIONS_SCHEMA } from './schema/localValidations.js';
import { LOCAL_QUEUE_SCHEMA } from './schema/localQueue.js';
import { PREVIEWS_SCHEMA } from './schema/previews.js';
import { REVIEW_DECISIONS_SCHEMA } from './schema/reviewDecisions.js';
import { RATE_LIMITS_SCHEMA } from './schema/rateLimits.js';
import { PR_DESCRIPTIONS_SCHEMA } from './schema/prDescriptions.js';
import { BOT_PR_RISKS_SCHEMA } from './schema/botPrRisks.js';
import { INVESTIGATIONS_SCHEMA } from './schema/investigations.js';
import { APP_ERRORS_SCHEMA } from './schema/appErrors.js';
import { APP_ERROR_TICKETS_SCHEMA } from './schema/appErrorTickets.js';
import { APP_ERROR_TRIAGE_SCHEMA } from './schema/appErrorTriage.js';
import { LESSONS_SCHEMA } from './schema/lessons.js';
import { GUIDANCE_SCHEMA } from './schema/guidance.js';
import { STEP_INS_SCHEMA } from './schema/stepIns.js';
import { HANDLED_SCHEMA } from './schema/handled.js';
import { SUPERVISOR_SCHEMA } from './schema/supervisor.js';
import { SHELVES_SCHEMA } from './schema/shelves.js';
import { STANDUPS_SCHEMA } from './schema/standups.js';
import { SIGNALS_SCHEMA } from './schema/signals.js';
import { FEATURE_SUPERVISORS_SCHEMA } from './schema/featureSupervisors.js';
import { MODULE_SUPERVISORS_SCHEMA } from './schema/moduleSupervisors.js';
import { SOURCE_READS_SCHEMA } from './schema/sourceReads.js';
import { AGENT_SPANS_SCHEMA } from './schema/agentSpans.js';
import { SEND_BACKS_SCHEMA } from './schema/sendBacks.js';
import { CHECK_VERDICTS_SCHEMA } from './schema/checkVerdicts.js';
import { FINDINGS_SCHEMA } from './schema/findings.js';
import { LABELS_SCHEMA } from './schema/labels.js';
import { LISTEN_SCHEMA } from './schema/listen.js';
import { AUTONOMY_SCHEMA } from './schema/autonomy.js';

export const SCHEMA =
  TASKS_SCHEMA +
  JOBS_SCHEMA +
  SCHEDULES_SCHEMA +
  PRIORITY_SCHEMA +
  RANKINGS_SCHEMA +
  PROFILE_OVERRIDES_SCHEMA +
  PAUSES_SCHEMA +
  AGENTS_SCHEMA +
  REMEDIES_SCHEMA +
  HUMAN_TASKS_SCHEMA +
  ISSUE_VERDICTS_SCHEMA +
  INSTRUCTIONS_SCHEMA +
  SCRATCH_SCHEMA +
  PLANS_SCHEMA +
  ESCALATIONS_SCHEMA +
  LANDINGS_SCHEMA +
  BRANCH_REAPS_SCHEMA +
  ENVIRONMENTS_SCHEMA +
  WATCHES_SCHEMA +
  REMOTE_VALIDATION_SCHEMA +
  REMOTE_INTENTS_SCHEMA +
  PR_WATCH_SEEDS_SCHEMA +
  WORK_ITEM_LINKS_SCHEMA +
  REVIEW_WAITS_SCHEMA +
  PR_ASSIGN_ASKS_SCHEMA +
  PR_REVIEWS_SCHEMA +
  PR_REVIEW_ROUTES_SCHEMA +
  PR_SPLITS_SCHEMA +
  PR_REVIEW_EXTERNALS_SCHEMA +
  PR_THREAD_REOPENS_SCHEMA +
  PR_REPLIES_SCHEMA +
  ISSUE_COMMENTS_SCHEMA +
  PR_THREAD_LABELS_SCHEMA +
  PR_ARCHIVE_SCHEMA +
  DECISIONS_SCHEMA +
  WORLD_SCHEMA +
  ERRORS_SCHEMA +
  GRAPH_SCHEMA +
  BUG_FILINGS_SCHEMA +
  RUN_SCHEMA +
  VALIDATION_SCHEMA +
  TICKETS_SCHEMA +
  SEQUENCES_SCHEMA +
  UPGRADES_SCHEMA +
  PETS_SCHEMA +
  TOWN_SCHEMA +
  LOCAL_RUNS_SCHEMA +
  SURFACE_REACH_SCHEMA +
  API_ERRORS_SCHEMA +
  MCP_CALLS_SCHEMA +
  POOL_SCHEMA +
  LOCAL_VALIDATIONS_SCHEMA +
  LOCAL_QUEUE_SCHEMA +
  PREVIEWS_SCHEMA +
  REVIEW_DECISIONS_SCHEMA +
  RATE_LIMITS_SCHEMA +
  PR_DESCRIPTIONS_SCHEMA +
  BOT_PR_RISKS_SCHEMA +
  INVESTIGATIONS_SCHEMA +
  APP_ERRORS_SCHEMA +
  APP_ERROR_TICKETS_SCHEMA +
  APP_ERROR_TRIAGE_SCHEMA +
  LESSONS_SCHEMA +
  GUIDANCE_SCHEMA +
  STEP_INS_SCHEMA +
  HANDLED_SCHEMA +
  SUPERVISOR_SCHEMA +
  FEATURE_SUPERVISORS_SCHEMA +
  MODULE_SUPERVISORS_SCHEMA +
  SHELVES_SCHEMA +
  STANDUPS_SCHEMA +
  SIGNALS_SCHEMA +
  SOURCE_READS_SCHEMA +
  AGENT_SPANS_SCHEMA +
  SEND_BACKS_SCHEMA +
  CHECK_VERDICTS_SCHEMA +
  FINDINGS_SCHEMA +
  LABELS_SCHEMA +
  LISTEN_SCHEMA +
  AUTONOMY_SCHEMA;
