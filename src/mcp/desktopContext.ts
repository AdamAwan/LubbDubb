import type { AgentManager } from '../agents/agentManager.js';
import type { AgentModels } from '../agents/modelPolicy.js';
import type { PermissionDesk } from '../agents/permissionDesk.js';
import type { RecoveryDesk } from '../agents/recoveryDesk.js';
import type { EjectionDesk } from '../ejection/desk.js';
import type { Config } from '../config/config.js';
import type { EnvironmentConfig } from '../environments/policy.js';
import type { ErrorRecorder } from '../errorLog.js';
import type { RemoteRun } from '../types.js';
import type { CycleStanding } from '../harness.js';
import type { EscalationInbox } from '../escalation/escalationInbox.js';
import type { LocalRunner } from '../localRun/runner.js';
import type { LocalRunWatch } from '../localRun/watch.js';
import type { PrRefStyle } from '../pr/prRef.js';
import type { PrAssignDesk } from '../pr/prAssignAsk.js';
import type { ProposalDesk } from '../proposals/proposalDesk.js';
import type { RuntimeControl } from '../runtimeControl.js';
import type { TicketFiler } from '../tickets/filing.js';
import type { IssueWatchContext } from '../issueWatch.js';
import type { ActionSink, SendResult, WorkItemAreaPathInput, WorkItemParentInput } from '../sink/actionSink.js';
import type { DiscussionFiles } from '../discussions/discussionFile.js';
import type { DiscussionPullDesk } from '../discussions/pullDesk.js';
import type { Store } from '../store/store.js';
import type { AskSnapshot, PrReadInputs } from '../asks/queue.js';
import type { RemoteSheetView, StateSection, UpcomingPlan } from '../wire.js';
import type { RemoteIntentDesk } from '../validation/remote/intent.js';
import type { RemoteRunDesk } from '../validation/remote/run.js';
import type { McpTool } from './protocol.js';
import type { WatchAsks } from '../environments/watchAsks.js';
import type { Listener } from '../listen/listener.js';
import type { ListenPolicy } from '../listen/policy.js';

// → docs/spec/11-mcp-tools.md

/** What a write here tells the cockpit — the same broadcast the matching route sends. */
export type DesktopChange = { type: 'world:changed' } | { type: 'dirty'; sections: StateSection[] };

/**
 * Remote validation as the cockpit's sheet drives it, so the operator's own Claude Code asks the
 * harness to run a tenant's checks rather than running them itself.
 * → docs/spec/11-mcp-tools.md#remote-validation-from-the-desktop
 */
export interface DesktopRemoteValidation {
  /** This goal's sheets, folded exactly as the cockpit's `remoteSheets` are. */
  sheets(goalRef: string): RemoteSheetView[];
  give: RemoteIntentDesk['give'];
  press: RemoteRunDesk['press'];
  cancel(goalRef: string, environment: string): RemoteRun | null;
  prepareTenant(environment: string): ReturnType<RemoteRunDesk['beginPrepareTenant']>;
  /** What answers each tenant step, as the press runs it. Null for an environment config does not name. */
  tenantSteps(environment: string): ReturnType<RemoteRunDesk['tenantSteps']> | null;
}

export interface DesktopToolDeps {
  store: Store;
  claimMinutes: number;
  validationRoot: string;
  environments: EnvironmentConfig[];
  prRefStyle?: PrRefStyle;
  localRun(): LocalRunner;
  localRunWatch(): LocalRunWatch;
  proposals(): ProposalDesk;
  prAssign(): PrAssignDesk;
  runCycle(): Promise<void>;
  remoteValidation(): DesktopRemoteValidation;
  /** The readings only a person can take — the object the cockpit's paste box answers through. */
  watchAsks(): Pick<WatchAsks, 'open' | 'answer'>;

  runtimeControl: RuntimeControl;
  harness(): { upcoming: UpcomingPlan | null; inFlightCycle: CycleStanding | null };
  escalations(): EscalationInbox;
  agents(): AgentManager;
  filing(): TicketFiler;
  briefConfig(): Config;
  renderTicketBody(vars: Record<string, string>): string;
  profileNames(): string[];
  permissions(): PermissionDesk;
  recovery(): RecoveryDesk;
  ejections(): EjectionDesk;
  connector: IssueWatchContext['sink'] & {
    canPlaceWorkItem(): boolean;
    setWorkItemParent(input: WorkItemParentInput): Promise<SendResult>;
    setWorkItemAreaPath(input: WorkItemAreaPathInput): Promise<SendResult>;
  };
  /** The foundation's sink, so each comment is recorded as the harness's own. → docs/spec/40-discussions.md#publishing */
  comments: Pick<ActionSink, 'upsertIssueComment'>;
  /** The one object every discussion read and write goes through. → docs/spec/40-discussions.md#the-desktop-tools */
  discussions: DiscussionFiles;
  discussionPulls: Pick<DiscussionPullDesk, 'pull'>;
  errors?: ErrorRecorder;
  labelPrefix: string;
  issueContainerTypes: string[];
  agentModels: AgentModels | undefined;
  /** "Needs you" as a one-at-a-time reader walks it, with its inputs — `askSnapshot` in `src/server/askReads.ts`. */
  asks(): AskSnapshot;
  /** What `pr_read` reads, with no queue built — `prInputs` in `src/server/askReads.ts`. */
  prInputs(): PrReadInputs;
  /** The listen loop `ask_wait` holds open. → docs/spec/44-needs-you.md#the-wait */
  listener: Pick<Listener, 'wait'>;
  /** The running `listen` policy, read at each call. → docs/spec/44-needs-you.md#sending-by-itself */
  listen(): ListenPolicy;
  /** Where the cockpit is served, for a link to the ask an answer here cannot give; null where none is. */
  cockpitUrl: string | null;
  /** Re-emitted by `McpDesktopServer` as `changed`, which the hub broadcasts. */
  changed(change: DesktopChange): void;
  now(): string;
}

export interface DesktopSession {
  label: string;
  held: { originRef: string; checkId: string; claimedAt: string | null } | null;
  /** Asks passed over with `ask_skip`, for this connection only. → docs/spec/11-mcp-tools.md#the-next-ask-loop */
  skipped?: Set<string>;
}

export type DesktopToolFactory = (deps: DesktopToolDeps, session: DesktopSession) => Omit<McpTool, 'name'>;
