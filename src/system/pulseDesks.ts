import type { Agent, PrReview, PulsePassOutcome, PrReviewRoute, TaskSummary, WorldSnapshot } from '../types.js';
import type { Store } from '../store/store.js';
import type { ErrorRecorder } from '../errorLog.js';
import type { LimitResumeFailure } from '../agents/agentManager.js';
import type { AppraisalDesk } from '../intake/appraisalDesk.js';
import type { TrackerFieldsDesk } from '../tickets/trackerFieldsDesk.js';
import type { AreaPathDirectory } from '../intake/areaPaths.js';
import type { SpendBurnDesk } from '../insights/spendBurnDesk.js';
import type { PrReviewPolicy } from '../review/policy.js';
import { askReviewedElsewhere, type ReviewProber } from '../review/reviewedElsewhere.js';
import type { ReviewRouteDesk } from '../review/extensionReview.js';
import { awaitingReview } from '../pr/prHealth.js';
import { isActiveTask } from '../tasks.js';
import { runsToRecord, type CompletionSignals } from '../runs/runs.js';
import type { PlanReconciler } from '../plans/planReconciler.js';
import type { PrNamingDesk } from '../pr/prNamingDesk.js';
import type { PrBodyEditDesk } from '../pr/prBodyEditDesk.js';
import type { PrDescriptionDesk } from '../pr/prDescriptionDesk.js';
import type { PrAnswersDesk } from '../pr/prAnswersDesk.js';
import type { PrWatchDesk } from '../pr/prWatchDesk.js';
import type { PrWorkItemDesk } from '../pr/prWorkItemDesk.js';
import type { BranchReapDesk } from '../pr/branchReapDesk.js';
import type { StackLandingDesk } from '../stacks/landingDesk.js';
import type { ValidationAskDesk } from '../validation/askDesk.js';
import type { ValidationReadyDesk } from '../validation/readyDesk.js';
import type { DeliveryCloseOutDesk } from '../delivery/closeOutDesk.js';
import type { UnwatchedChildDesk } from '../features/unwatchedDesk.js';
import type { ScheduleDesk } from '../schedules/scheduleDesk.js';
import type { BotPrRiskDesk } from '../botPrs/riskDesk.js';
import type { WorkGraphRecorder } from '../graph/workGraphRecorder.js';
import type { EnvironmentDesk } from '../environments/environmentDesk.js';
import type { AppErrorDesk } from '../appErrors/desk.js';
import type { AppErrorTrackerDesk } from '../appErrors/tracker.js';
import type { AppErrorTriageDesk } from '../appErrors/triageDesk.js';
import type { LessonDesk } from '../lessons/lessonDesk.js';
import type { RemoteValidationDesk } from '../validation/remote/desk.js';
import type { RemoteIntentDesk } from '../validation/remote/intent.js';
import type { PoolDesk } from '../pool/poolDesk.js';
import type { CloneUpkeepDesk } from '../git/cloneUpkeep.js';
import type { DiscussionPullDesk } from '../discussions/pullDesk.js';
import type { PulseLedger } from './pulseLedger.js';

// → docs/spec/pulse.md

const MINUTE = 60_000;

export interface PulseDeps {
  store: Store;
  errors: ErrorRecorder;
  review: PrReviewPolicy;
  reviewProber?: ReviewProber;
  reviewRoutes?: ReviewRouteDesk;
  plans?: PlanReconciler;
  prWatch?: PrWatchDesk;
  prWorkItems?: PrWorkItemDesk;
  naming?: PrNamingDesk;
  prBodyEdits?: PrBodyEditDesk;
  prDescriptions?: PrDescriptionDesk;
  prAnswers?: PrAnswersDesk;
  branchReaps?: BranchReapDesk;
  landings?: StackLandingDesk;
  validationAsks?: ValidationAskDesk;
  schedules?: ScheduleDesk;
  botPrRisks?: BotPrRiskDesk;
  updates?: { run(): Promise<void> };
  graph?: WorkGraphRecorder;
  environments?: EnvironmentDesk;
  appErrors?: AppErrorDesk;
  appErrorTracker?: AppErrorTrackerDesk;
  appErrorTriage?: AppErrorTriageDesk;
  lessons?: LessonDesk;
  remoteValidation?: RemoteValidationDesk;
  remoteIntents?: RemoteIntentDesk;
  validationReady?: ValidationReadyDesk;
  closeOuts?: DeliveryCloseOutDesk;
  unwatchedChildren?: UnwatchedChildDesk;
  pool?: PoolDesk;
  discussionPulls?: DiscussionPullDesk;
  fleet?: { resumeExpiredParks(): LimitResumeFailure[]; completeExpiredStalls(): string[] };
  retention?: { run(): void };
  recordingRetention?: { run(): void };
  v1BackupRetention?: { run(): void };
  burn?: SpendBurnDesk;
  /** Takes switches back on the record and raises the day's spot-check. → docs/spec/autonomy.md#taking-it-back */
  autonomy?: { run(): void };
  cloneUpkeep?: CloneUpkeepDesk;
  escalations?: {
    tidyDeadAgents(): unknown[];
    tidySettledMerges(): unknown[];
    tidyClosedBlocks(world: WorldSnapshot): unknown[];
    tidySettledPrAsks(world: WorldSnapshot): unknown[];
  };
  appraisals?: AppraisalDesk;
  trackerFields?: TrackerFieldsDesk;
  areaPaths?: AreaPathDirectory;
  localValidations?: { sweep(): void };
  localValidationAuto?: { run(world: WorldSnapshot): Promise<void> };
  /** → docs/spec/local-queue.md#running-the-head */
  localQueue?: { run(): Promise<void> };
  /** `localQueue.on`: the queue's run is dispatched and rule `local-validation` stands down. */
  localQueueOn?: () => boolean;
  /** `localQueue.skill`, named in the queue's briefs. */
  localQueueSkill?: () => string;
  localValidationTickets?: { run(): Promise<void> };
  tickets?: { run(): Promise<void> };
  supervisorTimers?: { run(): void };
  supervisorAppErrors?: { run(): void };
  standingReads?: { run(): void };
  supervisors?: { run(): void };
  /** Where each pass's outcome is recorded; absent records nothing and paces nothing. */
  pulseLedger?: PulseLedger;
}

export type PulsePhase =
  | 'reconcile'
  | 'open'
  | 'afterTasks'
  | 'afterAgents'
  | 'afterVerdicts'
  | 'afterOrigins'
  | 'afterReviews'
  | 'afterExecute';

interface PulseReadings {
  reconcile: { world: WorldSnapshot; previousWorld: WorldSnapshot | null; readWorld: boolean };
  open: Record<string, never>;
  afterTasks: { world: WorldSnapshot; tasks: readonly TaskSummary[] };
  afterAgents: { tasks: readonly TaskSummary[]; agents: Agent[] };
  afterVerdicts: { world: WorldSnapshot };
  afterOrigins: { world: WorldSnapshot; tasks: readonly TaskSummary[]; signals: CompletionSignals };
  afterReviews: { dispatchWorld: WorldSnapshot; prReviews: PrReview[]; prReviewRoutes: PrReviewRoute[] };
  afterExecute: Record<string, never>;
}

interface PulsePass<P extends PulsePhase = PulsePhase, I extends string = string> {
  id: I;
  readWorld: boolean;
  /** Runs at most this often; absent runs on every cycle. */
  every?: number;
  /** Runs every cycle and the desk keeps its own, finer clock. */
  pacesItself?: true;
  /** The dep whose absence turns the pass off; absent names the dep of the pass's own id, null none. */
  uses?: keyof PulseDeps | null;
  run(deps: PulseDeps, at: PulseReadings[P]): unknown;
}

interface PulseEntry<P extends PulsePhase = PulsePhase, I extends string = string> extends PulsePass<P, I> {
  phase: P;
}

function phase<P extends PulsePhase, const T extends readonly PulsePass<P>[]>(
  name: P,
  passes: T,
): { [K in keyof T]: T[K] & { phase: P } } {
  return passes.map((entry) => ({ ...entry, phase: name })) as { [K in keyof T]: T[K] & { phase: P } };
}

const ENTRIES = [
  ...phase('reconcile', [
    { id: 'plans', readWorld: true, run: (d, at) => d.plans?.reconcile(at.world) },
    { id: 'prWatch', readWorld: true, run: (d, at) => d.prWatch?.run(at.world) },
    { id: 'prWorkItems', readWorld: true, run: (d, at) => d.prWorkItems?.run(at.world) },
    { id: 'naming', readWorld: true, run: (d, at) => d.naming?.run(at.world) },
    { id: 'prBodyEdits', readWorld: true, run: (d, at) => d.prBodyEdits?.run(at.world) },
    { id: 'prDescriptions', readWorld: false, run: (d, at) => d.prDescriptions?.run(at.world) },
    { id: 'prAnswers', readWorld: true, run: (d, at) => d.prAnswers?.run(at.world) },
    { id: 'branchReaps', readWorld: true, run: (d, at) => d.branchReaps?.run(at.world) },
    { id: 'landings', readWorld: false, run: (d, at) => d.landings?.settle(at.world) },
    { id: 'validationAsks', readWorld: false, run: (d) => d.validationAsks?.run() },
    { id: 'schedules', pacesItself: true, readWorld: false, run: (d) => d.schedules?.run() },
    { id: 'botPrRisks', pacesItself: true, readWorld: false, run: (d) => void d.botPrRisks?.run() },
    { id: 'updates', pacesItself: true, readWorld: true, run: (d) => d.updates?.run() },
    { id: 'graph', readWorld: false, run: (d, at) => d.graph?.record(at.world) },
    { id: 'environments', pacesItself: true, readWorld: true, run: (d, at) => d.environments?.run(at.world) },
    { id: 'appErrors', pacesItself: true, readWorld: true, run: (d) => d.appErrors?.run() },
    { id: 'appErrorTracker', readWorld: true, run: (d) => d.appErrorTracker?.run() },
    { id: 'appErrorTriage', readWorld: false, run: (d) => d.appErrorTriage?.run() },
    { id: 'lessons', readWorld: false, run: (d, at) => d.lessons?.run(at.world) },
    { id: 'remoteValidation', readWorld: true, run: (d) => d.remoteValidation?.run() },
    { id: 'remoteIntents', readWorld: true, run: (d) => d.remoteIntents?.run() },
    { id: 'validationReady', readWorld: false, run: (d, at) => d.validationReady?.run(at.world) },
    { id: 'closeOuts', readWorld: false, run: (d, at) => d.closeOuts?.run(at.world) },
    { id: 'unwatchedChildren', readWorld: false, run: (d, at) => d.unwatchedChildren?.run(at.world) },
    { id: 'pool', every: 5 * MINUTE, readWorld: true, run: (d) => d.pool?.run() },
    { id: 'discussionPulls', pacesItself: true, readWorld: true, run: (d, at) => d.discussionPulls?.run(at.world) },
    { id: 'supervisorTimers', readWorld: false, run: (d) => d.supervisorTimers?.run() },
    { id: 'supervisorAppErrors', readWorld: false, run: (d) => d.supervisorAppErrors?.run() },
    { id: 'standingReads', readWorld: false, run: (d) => d.standingReads?.run() },
    { id: 'trackerFields', every: MINUTE, readWorld: false, run: (d) => d.trackerFields?.run() },
  ]),
  ...phase('open', [
    { id: 'parks', uses: 'fleet', readWorld: false, run: (d) => resumeExpiredParks(d) },
    { id: 'stalls', uses: 'fleet', readWorld: false, run: (d) => d.fleet?.completeExpiredStalls() },
    { id: 'retention', pacesItself: true, readWorld: false, run: (d) => d.retention?.run() },
    { id: 'recordingRetention', pacesItself: true, readWorld: false, run: (d) => d.recordingRetention?.run() },
    { id: 'v1BackupRetention', pacesItself: true, readWorld: false, run: (d) => d.v1BackupRetention?.run() },
    { id: 'autonomy', every: MINUTE, readWorld: false, run: (d) => d.autonomy?.run() },
  ]),
  ...phase('afterTasks', [{ id: 'reviewWaits', uses: null, readWorld: false, run: (d, at) => foldReviewWaits(d, at) }]),
  ...phase('afterAgents', [
    { id: 'burn', readWorld: false, run: (d, at) => d.burn?.run({ agents: at.agents, tasks: at.tasks }) },
    { id: 'deadAgents', uses: 'escalations', readWorld: false, run: (d) => d.escalations?.tidyDeadAgents() },
    { id: 'settledMerges', uses: 'escalations', readWorld: false, run: (d) => d.escalations?.tidySettledMerges() },
    {
      id: 'cloneUpkeep',
      pacesItself: true,
      readWorld: false,
      run: (d, at) => d.cloneUpkeep?.run({ agents: at.agents }),
    },
  ]),
  ...phase('afterVerdicts', [
    { id: 'appraisals', readWorld: true, run: (d, at) => d.appraisals?.announce(at.world) },
    { id: 'areaPaths', pacesItself: true, readWorld: true, run: (d) => d.areaPaths?.refresh() },
    {
      id: 'closedBlocks',
      uses: 'escalations',
      readWorld: true,
      run: (d, at) => d.escalations?.tidyClosedBlocks(at.world),
    },
    {
      id: 'settledPrAsks',
      uses: 'escalations',
      readWorld: true,
      run: (d, at) => d.escalations?.tidySettledPrAsks(at.world),
    },
  ]),
  ...phase('afterOrigins', [{ id: 'issueRuns', uses: null, readWorld: false, run: (d, at) => recordIssueRuns(d, at) }]),
  ...phase('afterReviews', [
    { id: 'reviewedElsewhere', uses: 'reviewProber', readWorld: true, run: (d, at) => askReviewedElsewhere(d, at) },
    { id: 'reviewRoutes', readWorld: false, run: (d, at) => void d.reviewRoutes?.run(at) },
    { id: 'localValidations', readWorld: false, run: (d) => d.localValidations?.sweep() },
    { id: 'localValidationAuto', readWorld: true, run: (d, at) => d.localValidationAuto?.run(at.dispatchWorld) },
    { id: 'localQueue', readWorld: false, run: (d) => d.localQueue?.run() },
  ]),
  ...phase('afterExecute', [
    { id: 'tickets', readWorld: true, run: (d) => d.tickets?.run() },
    { id: 'localValidationTickets', readWorld: false, run: (d) => d.localValidationTickets?.run() },
    { id: 'supervisors', readWorld: false, run: (d) => d.supervisors?.run() },
  ]),
];

export type PulseId = (typeof ENTRIES)[number]['id'];

export const PULSE_PIPELINE: readonly PulseEntry[] = ENTRIES;

export const PULSE_PHASES: readonly PulsePhase[] = [
  'reconcile',
  'open',
  'afterTasks',
  'afterAgents',
  'afterVerdicts',
  'afterOrigins',
  'afterReviews',
  'afterExecute',
];

export async function runPulse<P extends PulsePhase>(
  phase: P,
  deps: PulseDeps,
  at: PulseReadings[P],
  readWorld: boolean,
  mark?: (pass: string | null) => void,
): Promise<void> {
  const ledger = deps.pulseLedger;
  for (const entry of PULSE_PIPELINE) {
    if (entry.phase !== phase) continue;
    const skip = skipReason(entry, deps, readWorld, ledger);
    if (skip !== null) {
      ledger?.skipped(entry.id, skip);
      continue;
    }
    mark?.(entry.id);
    const started = ledger?.now();
    await entry.run(deps, at);
    if (ledger !== undefined && started !== undefined) ledger.ran(entry.id, started);
  }
  mark?.(null);
}

function skipReason(
  entry: PulseEntry,
  deps: PulseDeps,
  readWorld: boolean,
  ledger: PulseLedger | undefined,
): Exclude<PulsePassOutcome, 'ran'> | null {
  if (!passIsOn(entry, deps)) return 'off';
  if (entry.readWorld && !readWorld) return 'noRead';
  if (ledger !== undefined && !ledger.due(entry.id, entry.every)) return 'notDue';
  return null;
}

function passIsOn(entry: PulseEntry, deps: PulseDeps): boolean {
  const uses = entry.uses === undefined ? (entry.id as keyof PulseDeps) : entry.uses;
  return uses === null || deps[uses] !== undefined;
}

function resumeExpiredParks(deps: PulseDeps): void {
  for (const { agentId, error } of deps.fleet?.resumeExpiredParks() ?? [])
    deps.errors.record({
      source: 'agent',
      message: `Agent ${agentId} could not be resumed after its usage limit cleared; it stays parked`,
      detail: error,
    });
}

function foldReviewWaits(deps: PulseDeps, at: PulseReadings['afterTasks']): void {
  deps.store.reviewWaits.foldReviewWaits(
    at.world.pullRequests
      .filter((pr) =>
        awaitingReview(
          pr,
          at.tasks.some((t) => isActiveTask(t) && t.branch === pr.branch),
        ),
      )
      .map((pr) => pr.number),
  );
}

function recordIssueRuns(deps: PulseDeps, at: PulseReadings['afterOrigins']): void {
  try {
    for (const r of runsToRecord(at.world.issues, at.tasks, at.signals)) deps.store.runs.recordIssueRun(r);
  } catch (err) {
    deps.errors.record({
      source: 'cycle',
      message: `Recording issue runs failed: ${(err as Error).message}`,
      detail: (err as Error).stack ?? null,
    });
  }
}
