import { MCP_TOOL_NAMES, type McpToolName, toolsForRule } from './names.js';
import type { McpTool } from './protocol.js';
import { retiredTools } from './retiredTools.js';
import { buildToolContext, type McpIdentity, type McpToolDeps, type ToolFactory } from './tools/context.js';
import { appraiseIssue } from './tools/appraiseIssue.js';
import { reportInvestigation } from './tools/reportInvestigation.js';
import { assessIssue } from './tools/assessIssue.js';
import { concludePart } from './tools/concludePart.js';
import { concludeWork } from './tools/concludeWork.js';
import { escalate } from './tools/escalate.js';
import { featureSummary } from './tools/featureSummary.js';
import { botPrRisk } from './tools/botPrRisk.js';
import { appErrorTriage } from './tools/appErrorTriage.js';
import { appErrorDetail } from './tools/appErrorDetail.js';
import { dependencyOutcome } from './tools/dependencyOutcome.js';
import { sequenceSubmit } from './tools/sequenceSubmit.js';
import { lessonConclude } from './tools/lessonConclude.js';
import { linkTicket } from './tools/linkTicket.js';
import { noteProgress } from './tools/noteProgress.js';
import { openPr } from './tools/openPr.js';
import { planNotNeeded } from './tools/planNotNeeded.js';
import { planCorrect } from './tools/planCorrect.js';
import { planSubmit } from './tools/planSubmit.js';
import { reportRemedy } from './tools/reportRemedy.js';
import { replyToReview } from './tools/replyToReview.js';
import { requestHumanTask } from './tools/requestHumanTask.js';
import { requestPermission } from './tools/requestPermission.js';
import { retroSubmit } from './tools/retroSubmit.js';
import { reviewReport } from './tools/reviewReport.js';
import { reviewRoute } from './tools/reviewRoute.js';
import { splitAssess } from './tools/splitAssess.js';
import { prDescribe } from './tools/prDescribe.js';
import { descriptionReview } from './tools/descriptionReview.js';
import { prAnswers } from './tools/prAnswers.js';
import { scratchAppend } from './tools/scratchAppend.js';
import { scratchRead } from './tools/scratchRead.js';
import { planPrototype } from './tools/planPrototype.js';
import { discussionAdd } from './tools/discussionAdd.js';
import { validationAmend } from './tools/validationAmend.js';
import { validationPlan } from './tools/validationPlan.js';
import { validationReport } from './tools/validationReport.js';
import { remoteValidationReport } from './tools/remoteValidationReport.js';
import { remoteValidationListing } from './tools/remoteValidationListing.js';
import { localValidationPlan } from './tools/localValidationPlan.js';
import { localRunRead } from './tools/localRunRead.js';
import { localValidationReport } from './tools/localValidationReport.js';
import { watchPlan } from './tools/watchPlan.js';
import { stateDeclare } from './tools/stateDeclare.js';
import { worldRead } from './tools/worldRead.js';
import { evidenceRecord } from './tools/evidenceRecord.js';
import { localQueueReport } from './tools/localQueueReport.js';
import { localQueueStep } from './tools/localQueueStep.js';

// → docs/spec/tool-channel.md

const TOOLS: Record<McpToolName, ToolFactory> = {
  plan_submit: planSubmit,
  plan_correct: planCorrect,
  plan_not_needed: planNotNeeded,
  escalate,
  world_read: worldRead,
  request_human_task: requestHumanTask,
  note_progress: noteProgress,
  request_permission: requestPermission,
  link_ticket: linkTicket,
  conclude_work: concludeWork,
  assess_issue: assessIssue,
  conclude_part: concludePart,
  appraise_issue: appraiseIssue,
  report_investigation: reportInvestigation,
  scratch_append: scratchAppend,
  scratch_read: scratchRead,
  plan_prototype: planPrototype,
  discussion_add: discussionAdd,
  retro_submit: retroSubmit,
  feature_summary: featureSummary,
  bot_pr_risk: botPrRisk,
  app_error_triage: appErrorTriage,
  app_error_detail: appErrorDetail,
  dependency_outcome: dependencyOutcome,
  sequence_submit: sequenceSubmit,
  open_pr: openPr,
  reply_to_review: replyToReview,
  validation_amend: validationAmend,
  validation_plan: validationPlan,
  validation_report: validationReport,
  remote_validation_report: remoteValidationReport,
  remote_validation_listing: remoteValidationListing,
  local_validation_plan: localValidationPlan,
  local_run_read: localRunRead,
  local_validation_report: localValidationReport,
  watch_plan: watchPlan,
  state_declare: stateDeclare,
  review_report: reviewReport,
  review_route: reviewRoute,
  split_assess: splitAssess,
  pr_describe: prDescribe,
  description_review: descriptionReview,
  pr_answers: prAnswers,
  report_remedy: reportRemedy,
  lesson_conclude: lessonConclude,
  evidence_record: evidenceRecord,
  local_queue_step: localQueueStep,
  local_queue_report: localQueueReport,
};

export function buildTools(deps: McpToolDeps, identity: McpIdentity): McpTool[] {
  const ctx = buildToolContext(deps, identity);
  const advertised = toolsForRule(identity.task.rule ?? null);
  return [
    ...MCP_TOOL_NAMES.map((name) => ({
      name,
      ...TOOLS[name](ctx),
      ...(advertised.has(name) ? {} : { hidden: true }),
    })),
    ...retiredTools(),
  ];
}
