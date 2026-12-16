import type {
  AppState,
  PrPerson,
  BugFiling,
  GoalWatchDeclaration,
  BuildReading,
  InvestigationResolution,
  ListenItem,
  JobAttachmentInput,
  LocalRunView,
  LocalQueuePayload,
  LocalValidationView,
  RecoveryVerdict,
  StackLanding,
  StateSection,
  UpgradeAction,
  SnoozeTarget,
  CaveatAnswerInput,
  CheckDecline,
  PrDescriptionDraft,
  PrDescriptionVersion,
} from './types.js';
import type {
  NotesCorrectedPayload,
  WakeBudgetResetPayload,
  AgentFilesPayload,
  GoalAgentsPayload,
  InsightsPagePayload,
  WatchPayload,
  FindingActedPayload,
  LabelDecidedPayload,
  AgentTranscript,
  CiPolicyPayload,
  BotPrsPayload,
  HandledAction,
  HandledPayload,
  StandupsPage,
  StandupStarted,
  SignalsPage,
  SourceHistoryPage,
  SourceReadsPage,
  ScriptPromoteStarted,
  SignalsRefreshStarted,
  InboxDrop,
  InboxPayload,
  LaterMatchesPayload,
  AppErrorsPayload,
  AppErrorDetail,
  AppErrorDismissPayload,
  AppErrorPressPayload,
  AppErrorSearchPayload,
  AppErrorTriagePressPayload,
  FaultReports,
  PetCatalogue,
  PlanHistory,
  McpChannelPayload,
  PluginInstallPayload,
  PluginStatusPayload,
  PromptsPayload,
  RetrospectivePayload,
  RunClearOut,
  RunningConfigPayload,
  SetupPayload,
  SetupResolvePayload,
  ConfigSavePayload,
  ConfigPreviewPayload,
  ScratchpadPayload,
  WorkRootsPayload,
  TicketsPayload,
  DiscussionReading,
  FeatureBoardPayload,
  FeatureSequence,
  WorkSubtreePayload,
  TenantCommandOutput,
  SupervisorFeedPage,
  SupervisorGoalPayload,
  SupervisorTranscriptPayload,
  TracePayload,
} from '../../src/wire.js';
import { authFetch, del, json, post, put } from './apiTransport.js';

export { UnauthorizedError } from './apiTransport.js';
export type { WsClient } from './apiSocket.js';

// → docs/spec/http-api.md

export const api = {
  getState: (sections?: ReadonlySet<StateSection> | null) =>
    authFetch(
      sections === undefined || sections === null ? '/api/state' : `/api/state?sections=${[...sections].join(',')}`,
    ).then((r) => json<Partial<AppState>>(r)),
  getTranscript: (agentId: string, from = 0) =>
    authFetch(`/api/agents/${agentId}/transcript${from > 0 ? `?from=${from}` : ''}`).then((r) =>
      json<AgentTranscript>(r),
    ),
  getAgentFiles: (agentId: string) => authFetch(`/api/agents/${agentId}/files`).then((r) => json<AgentFilesPayload>(r)),
  getGoalAgents: (ref: string, prs: readonly number[]) =>
    authFetch(
      `/api/issues/${/^issue:(\d+)$/.exec(ref)?.[1] ?? ''}/agents${prs.length > 0 ? `?prs=${prs.join(',')}` : ''}`,
    ).then((r) => json<GoalAgentsPayload>(r)),
  getWorkRoots: () => authFetch('/api/work').then((r) => json<WorkRootsPayload>(r)),
  getWorkSubtree: (ref: string) =>
    authFetch(`/api/work/${encodeURIComponent(ref)}`).then((r) => json<WorkSubtreePayload>(r)),
  getTickets: (query: {
    watch: string;
    tracking: string;
    state: string;
    feature: string | null;
    order: string;
    cursor: string | null;
  }) => {
    const params = new URLSearchParams();
    if (query.watch !== 'any') params.set('watch', query.watch);
    if (query.tracking !== 'live') params.set('tracking', query.tracking);
    if (query.state !== 'any') params.set('state', query.state);
    if (query.feature !== null) params.set('feature', query.feature);
    if (query.order !== 'added') params.set('order', query.order);
    if (query.cursor !== null) params.set('cursor', query.cursor);
    const search = params.toString();
    return authFetch(`/api/tickets${search === '' ? '' : `?${search}`}`).then((r) => json<TicketsPayload>(r));
  },
  getFeatures: () => authFetch('/api/features').then((r) => json<FeatureBoardPayload>(r)),
  getDiscussion: (number: number) => authFetch(`/api/discussions/${number}`).then((r) => json<DiscussionReading>(r)),
  answerFeatureSequence: (number: number, answer: 'accepted' | 'declined', by: string) =>
    post<FeatureSequence>(`/api/features/${number}/sequence`, { answer, by }),
  /* The pull-request descriptions of one goal: the newest of each described part, by
     slug, and one read for the whole board. */
  getGoalDescriptions: (number: number) =>
    authFetch(`/api/goals/${number}/descriptions`).then((r) =>
      json<{ parts: Record<string, PrDescriptionVersion> }>(r),
    ),
  /* Keyed by the pull request, because the pull request's page is where a description
     is written. The part is resolved server-side from the record `open_pr` wrote, so
     the cockpit holds no mapping of its own; `originRef` comes back null for a pull
     request that is not a part's and the panel draws nothing.
     → docs/spec/pull-request-descriptions.md#the-pull-requests-own-page-is-where-it-is-written */
  getPrDescription: (prNumber: number) =>
    authFetch(`/api/prs/${prNumber}/description`).then((r) =>
      json<{
        originRef: string | null;
        current: PrDescriptionVersion | null;
        versions: PrDescriptionVersion[];
        draft: PrDescriptionDraft | null;
      }>(r),
    ),
  writePrDescription: (prNumber: number, body: { text: string }) =>
    post<{ ok: true; version: PrDescriptionVersion }>(`/api/prs/${prNumber}/description`, body),
  handOffPrDescription: (prNumber: number) =>
    post<{ ok: true; draft: PrDescriptionDraft }>(`/api/prs/${prNumber}/description/handoff`),
  dismissPrDescriptionFindings: (prNumber: number) => post<{ ok: true }>(`/api/prs/${prNumber}/description/dismiss`),
  setFeaturePaused: (number: number, paused: boolean) =>
    post<{ ok: true; paused: boolean }>(`/api/features/${number}/pause`, { paused }),
  getRetrospective: (ref: string) =>
    authFetch(`/api/retrospectives/${encodeURIComponent(ref)}`).then((r) => json<RetrospectivePayload>(r)),
  getScratchpad: (ref: string) =>
    authFetch(`/api/scratchpads/${encodeURIComponent(ref)}`).then((r) => json<ScratchpadPayload>(r)),
  getInsights: () => authFetch('/api/insights').then((r) => json<InsightsPagePayload>(r)),
  getWatch: () => authFetch('/api/watch').then((r) => json<WatchPayload>(r)),
  actOnFinding: (subject: string, action: string) =>
    post<FindingActedPayload>('/api/insights/findings/act', { subject, action }),
  decideLabel: (question: string, name: string, into: string | null) =>
    post<LabelDecidedPayload>(
      '/api/insights/labels/decide',
      into === null ? { question, name, decision: 'approve' } : { question, name, decision: 'reject', into },
    ),
  logUsageEvents: (events: unknown[]): Promise<void> =>
    authFetch('/api/usage/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ events }),
      keepalive: true,
    }).then(
      () => undefined,
      () => undefined,
    ),
  getPetCatalogue: () => authFetch('/api/pets/catalogue').then((r) => json<PetCatalogue>(r)),

  getPrompts: () => authFetch('/api/prompts').then((r) => json<PromptsPayload>(r)),
  getSetup: () => authFetch('/api/setup').then((r) => json<SetupPayload>(r)),
  resolveSetup: (answers: { email: string; repoRoot: string }) =>
    post<SetupResolvePayload>('/api/setup/resolve', answers),
  getConfig: () => authFetch('/api/config').then((r) => json<RunningConfigPayload>(r)),
  saveConfig: (edits: { set?: Record<string, unknown>; clear?: string[]; baseline: string }) =>
    post<ConfigSavePayload>('/api/config', edits),
  restartHarness: (interrupt: boolean) => post<{ ok: true }>('/api/config/restart', { interrupt }),
  previewConfig: (edits: { set?: Record<string, unknown>; clear?: string[]; text?: string; baseline: string }) =>
    post<ConfigPreviewPayload>('/api/config/preview', edits),
  saveRawConfig: (edits: { text: string; baseline: string }) => post<ConfigSavePayload>('/api/config/raw', edits),
  getCiPolicy: () => authFetch('/api/ci-policy').then((r) => json<CiPolicyPayload>(r)),
  getHandled: () => authFetch('/api/handled').then((r) => json<HandledPayload>(r)),
  getStandups: () => authFetch('/api/standups?limit=10').then((r) => json<StandupsPage>(r)),
  writeStandup: () => post<StandupStarted>('/api/standups'),
  getSignals: () => authFetch('/api/signals?limit=5').then((r) => json<SignalsPage>(r)),
  refreshSignals: () => post<SignalsRefreshStarted>('/api/signals/refresh'),
  getSourceReads: () => authFetch('/api/source-reads').then((r) => json<SourceReadsPage>(r)),
  getSourceHistory: (owner?: number) =>
    authFetch(owner === undefined ? '/api/source-history' : `/api/source-history?owner=${owner}`).then((r) =>
      json<SourceHistoryPage>(r),
    ),
  stopSourceRead: (id: number) => post<{ ok: true; read: number }>(`/api/source-reads/${id}/stop`),
  promoteSourceScript: (name: string) =>
    post<ScriptPromoteStarted>(`/api/source-scripts/${encodeURIComponent(name)}/promote`),
  getSupervisorFeed: (query: { goal: number | null; before: number }) =>
    authFetch(
      `/api/supervisor/feed?before=${query.before}${query.goal === null ? '' : `&goal=${query.goal}`}&limit=100`,
    ).then((r) => json<SupervisorFeedPage>(r)),
  getSupervisorGoal: (goal: number) =>
    authFetch(`/api/supervisor/goal/${goal}`).then((r) => json<SupervisorGoalPayload>(r)),
  getSupervisorTranscript: (goal: number, session: string | null) =>
    authFetch(
      `/api/supervisor/goal/${goal}/transcript${session === null ? '' : `?session=${encodeURIComponent(session)}`}`,
    ).then((r) => json<SupervisorTranscriptPayload>(r)),
  getTrace: (of: string) => authFetch(`/api/trace?of=${encodeURIComponent(of)}`).then((r) => json<TracePayload>(r)),
  checkHandled: (ids: number[]) => post<{ ok: true }>('/api/handled/check', { ids }),
  revertHandled: (id: number, direction: 'undo' | 'redo') =>
    post<{ ok: true; action: HandledAction }>(`/api/handled/${id}/${direction}`),
  getInbox: () => authFetch('/api/inbox').then((r) => json<InboxPayload>(r)),
  dropInInbox: (body: {
    text: string;
    from?: string;
    about?: number;
    attachments?: { name: string; data: string }[];
  }) => post<{ ok: true; drop: InboxDrop }>('/api/inbox', body),
  scanTeams: () => post<{ ok: true; started: boolean }>('/api/inbox/teams/scan'),
  sortInboxAgain: (id: string) => post<{ ok: true }>(`/api/inbox/${encodeURIComponent(id)}/again`),
  removeInboxDrop: (id: string) => post<{ ok: true }>(`/api/inbox/${encodeURIComponent(id)}/remove`),
  settleInboxItem: (
    id: string,
    item: string,
    action: 'accept' | 'park' | 'drop' | 'ticketed' | 'reopen',
    home?: number,
  ) =>
    post<{ ok: true; drop: InboxDrop }>(
      `/api/inbox/${encodeURIComponent(id)}/items/${encodeURIComponent(item)}`,
      home === undefined ? { action } : { action, home },
    ),
  settleLaterItem: (id: string, action: 'move' | 'drop' | 'not-related', number?: number) =>
    post<{ ok: true }>(
      `/api/inbox/later/${encodeURIComponent(id)}`,
      number === undefined ? { action } : { action, number },
    ),
  getLaterMatches: (number: number) =>
    authFetch(`/api/inbox/related/${number}`).then((r) => json<LaterMatchesPayload>(r)),
  getInboxImage: (id: string, file: string) =>
    authFetch(`/api/inbox/${encodeURIComponent(id)}/images/${encodeURIComponent(file)}`).then(async (r) => {
      if (!r.ok) throw new Error(`${r.status}`);
      return URL.createObjectURL(await r.blob());
    }),
  getBotPrs: () => authFetch('/api/bot-prs').then((r) => json<BotPrsPayload>(r)),
  getAppErrors: () => authFetch('/api/app-errors').then((r) => json<AppErrorsPayload>(r)),
  getAppErrorDetail: (environment: string, fingerprint: string) =>
    authFetch(`/api/app-errors/detail?${new URLSearchParams({ environment, fingerprint }).toString()}`).then((r) =>
      json<AppErrorDetail>(r),
    ),
  fileAppErrorBug: (
    environment: string,
    fingerprint: string,
    opts: { investigate: boolean; unsearched: boolean; confirmGuess?: boolean },
  ) => post<AppErrorPressPayload>('/api/app-errors/file-bug', { environment, fingerprint, ...opts }),
  dismissAppErrorGoal: (key: string, goalRef: string) =>
    post<AppErrorDismissPayload>('/api/app-errors/dismiss', { key, goalRef }),
  reopenAppErrorTicket: (key: string) => post<AppErrorPressPayload>('/api/app-errors/reopen', { key }),
  searchAppErrorKey: (key: string) => post<AppErrorSearchPayload>('/api/app-errors/search', { key }),
  triageAppError: (environment: string, fingerprint: string) =>
    post<AppErrorTriagePressPayload>('/api/app-errors/triage', { environment, fingerprint }),
  claimBotPr: (prNumber: number) => post<{ ok: true }>(`/api/bot-prs/${prNumber}/claim`, {}),
  unclaimBotPr: (prNumber: number) => post<{ ok: true }>(`/api/bot-prs/${prNumber}/unclaim`, {}),
  listenSend: (item: ListenItem, again = false) =>
    post<{ ok: true }>('/api/listen/send', again ? { item, again } : { item }),
  closeBotPr: (prNumber: number) => post<{ ok: true }>(`/api/bot-prs/${prNumber}/close`, {}),
  summariseBotPrs: () => post<{ ok: true; prs: number }>('/api/bot-prs/risk', {}),
  getMcp: () => authFetch('/api/mcp').then((r) => json<McpChannelPayload>(r)),
  getPlugin: () => authFetch('/api/plugin').then((r) => json<PluginStatusPayload>(r)),
  installPlugin: () => post<PluginInstallPayload>('/api/plugin/install'),
  fileWorkItem: (ref: string) => post(`/api/work/${encodeURIComponent(ref)}/file`),
  setWorkItemIgnored: (ref: string, ignored: boolean) =>
    ignored
      ? post(`/api/work/${encodeURIComponent(ref)}/ignore`)
      : authFetch(`/api/work/${encodeURIComponent(ref)}/ignore`, { method: 'DELETE' }).then((r) =>
          json<{ ok: true }>(r),
        ),
  pulse: () => post('/api/pulse'),
  answerWaitingQuestion: (key: number, id: number, answer: string) =>
    post<{ answered: number }>(`/api/supervisor/${key}/questions/${id}/answer`, { answer }),
  resetWakeBudget: () => post<WakeBudgetResetPayload>('/api/supervisor/budget/reset'),
  correctBossNotes: (key: number, notes: string, reason: string) =>
    put<NotesCorrectedPayload>(`/api/supervisor/${key}/notes`, { notes, reason }),
  clearErrors: () => post<{ ok: true; cleared: number }>('/api/errors/clear'),
  faultReports: () => authFetch('/api/errors/reports').then((r) => json<FaultReports>(r)),
  answerEscalation: (id: string, response: string) => post(`/api/escalations/${id}/answer`, { response }),
  answerQuestions: (id: string, answers: (string | null)[]) => post(`/api/escalations/${id}/answer`, { answers }),
  dismissEscalation: (id: string, note?: string) =>
    post<{ ok: true; dismissedAs: string }>(`/api/escalations/${id}/dismiss`, { note }),
  decidePermission: (id: string, allow: boolean, note?: string) =>
    post<{ ok: true; allowed: boolean }>(`/api/escalations/${id}/permission`, { allow, note }),
  acceptProposal: (
    id: string,
    note?: string,
    acknowledged?: string[],
    answers?: CaveatAnswerInput[],
    declined?: CheckDecline[],
  ) => post<{ ok: boolean; detail: string }>(`/api/proposals/${id}/accept`, { note, acknowledged, answers, declined }),
  rejectProposal: (id: string, note?: string) =>
    post<{ ok: boolean; detail: string }>(`/api/proposals/${id}/reject`, { note }),
  backOutProposal: (id: string, verdict: 'close' | 'hold', note?: string) =>
    post<{ ok: boolean; detail: string }>(`/api/proposals/${id}/back-out`, { verdict, note }),
  respondAgent: (id: string, text: string) => post(`/api/agents/${id}/respond`, { text }),
  setControl: (patch: { cap?: number; paused?: boolean }) =>
    post<{ ok: true; cap: number; paused: boolean }>('/api/control', patch),
  setPrWatched: (prNumber: number, watched: boolean) =>
    post<{ ok: true; watched: boolean }>(`/api/prs/${prNumber}/watch`, { watched }),
  setStackLanding: (ref: string, landing: boolean) =>
    landing
      ? post<{ ok: true; landing: StackLanding }>(`/api/stacks/${encodeURIComponent(ref)}/land`)
      : authFetch(`/api/stacks/${encodeURIComponent(ref)}/land`, { method: 'DELETE' }).then((r) =>
          json<{ ok: true; landing: StackLanding }>(r),
        ),
  setIssueWatched: (issueNumber: number, watched: boolean) =>
    post<{ ok: true; watched: boolean }>(`/api/issues/${issueNumber}/watch`, { watched }),
  setIssueState: (issueNumber: number, state: string) =>
    post<{ ok: true; state: string }>(`/api/issues/${issueNumber}/state`, { state }),
  setGoalPriority: (issueNumber: number, priority: boolean) =>
    post<{ ok: true; priority: boolean }>(`/api/issues/${issueNumber}/priority`, { priority }),
  snoozeGoal: (issueNumber: number, snoozed: boolean, until: string | null) =>
    post<{ ok: true; snoozed: boolean; until: string | null }>(`/api/issues/${issueNumber}/snooze`, { snoozed, until }),
  liftCooldown: (issueNumber: number, origins: string[]) =>
    post<{ ok: true; lifted: string[] }>(`/api/issues/${issueNumber}/lift-cooldown`, { origins }),
  setIssueProfile: (issueNumber: number, profile: string | null) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/profile`, { profile: profile ?? '' }),
  setIssueParent: (issueNumber: number, parent: number | null) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/parent`, parent === null ? {} : { parent }),
  setIssueAreaPath: (issueNumber: number, areaPath: string | null) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/area-path`, { areaPath: areaPath ?? '' }),
  setPartProfile: (planId: string, slug: string, profile: string | null) =>
    post<{ ok: true }>(`/api/plans/${planId}/part-profile`, { slug, profile: profile ?? '' }),
  restartPart: (planId: string, slug: string) =>
    post<{ ok: true; detail: string }>(`/api/plans/${planId}/restart-part`, { slug }),
  regroupPlan: (planId: string, groups: { slug: string; atoms: string[]; title?: string; scope?: string }[]) =>
    post<{ ok: true; detail: string }>(`/api/plans/${planId}/regroup`, { groups }),
  setIssueConclusion: (issueNumber: number, verdict: 'done' | 'more_work' | null) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/conclusion`, { verdict }),
  addInstruction: (issueNumber: number, text: string) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/instruction`, { text }),
  overruleShortfall: (issueNumber: number, text: string) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/shortfall/overrule`, { text }),
  releaseEnvironmentGate: (issueNumber: number, released: boolean, note?: string) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/environment-gate`, { released, note }),
  assignPr: (prNumber: number, personId: string, name?: string) =>
    post<{ ok: true }>(`/api/prs/${prNumber}/assign`, { personId, name }),
  searchAssignees: (query: string) =>
    authFetch(`/api/prs/assignees?q=${encodeURIComponent(query)}`).then((r) => json<PrPerson[]>(r)),
  declineAssignPr: (prNumber: number) => post<{ ok: true }>(`/api/prs/${prNumber}/assign/decline`, {}),
  reopenPrThread: (prNumber: number, threadId: string, reopened: boolean) =>
    post<{ ok: true }>(`/api/prs/${prNumber}/threads/${encodeURIComponent(threadId)}/reopen`, { reopened }),
  withdrawInstruction: (issueNumber: number, id: string) =>
    authFetch(`/api/issues/${issueNumber}/instruction/${id}`, { method: 'DELETE' }).then((r) =>
      json<{ ok: true; standing: number }>(r),
    ),
  setIssueAppraisal: (issueNumber: number, verdict: 'workable' | 'unclear' | null) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/appraisal`, { verdict }),
  resolveInvestigation: (issueNumber: number, resolution: InvestigationResolution | null) =>
    post<{ ok: true }>(
      `/api/issues/${issueNumber}/investigation`,
      resolution === null ? { clear: true } : { resolution },
    ),
  raiseBug: (issueNumber: number, summary: string, title?: string) =>
    post<{ ok: true; filing: BugFiling }>(`/api/issues/${issueNumber}/bug`, { summary, title }),
  dismissRun: (issueNumber: number, note?: string) =>
    post<{ ok: true; cleared: RunClearOut }>(
      `/api/issues/${issueNumber}/dismiss-run`,
      note === undefined ? undefined : { note },
    ),
  replan: (planId: string, fresh?: boolean) =>
    post<{ ok: true }>(`/api/plans/${planId}/replan`, fresh === true ? { fresh: true } : undefined),
  ruleRemoteQuery: (issueNumber: number, environment: string, rowId: string, accept: boolean) => {
    return post<{ ok: true }>(
      `/api/issues/${issueNumber}/remote-validation/${encodeURIComponent(environment)}/queries/` +
        encodeURIComponent(rowId.slice(rowId.indexOf(':') + 1)),
      { accept },
    );
  },
  selectRemoteRow: (issueNumber: number, environment: string, rowId: string, selected: boolean) =>
    post<{ ok: true }>(
      `/api/issues/${issueNumber}/remote-validation/${encodeURIComponent(environment)}/rows/` +
        `${encodeURIComponent(rowId)}`,
      { selected },
    ),
  setUpRemoteSheet: (issueNumber: number, environment: string) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/remote-validation/${encodeURIComponent(environment)}/sheet`),
  giveRemoteOk: (issueNumber: number, environment: string) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/remote-validation/${encodeURIComponent(environment)}/ok`),
  withdrawRemoteOk: (issueNumber: number, environment: string) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/remote-validation/${encodeURIComponent(environment)}/ok/withdraw`),
  markRemoteNotHere: (issueNumber: number, environment: string, note: string) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/remote-validation/${encodeURIComponent(environment)}/not-here`, {
      note,
    }),
  cancelRemoteRun: (issueNumber: number, environment: string) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/remote-validation/${encodeURIComponent(environment)}/cancel`),
  reseedRemoteTenant: (issueNumber: number, environment: string) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/remote-validation/${encodeURIComponent(environment)}/reseed`),
  acceptWatch: (issueNumber: number) => post<{ ok: true }>(`/api/issues/${issueNumber}/watch/accept`),
  sendBackWatch: (issueNumber: number, words: string) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/watch/send-back`, { words }),
  saveWatchCheck: (issueNumber: number, check: GoalWatchDeclaration) =>
    put<{ ok: true; dryRun: string[] }>(
      `/api/issues/${issueNumber}/watch/checks/${encodeURIComponent(check.id)}`,
      check,
    ),
  deleteWatchCheck: (issueNumber: number, checkId: string) =>
    del<{ ok: true }>(`/api/issues/${issueNumber}/watch/checks/${encodeURIComponent(checkId)}`),
  answerWatchAsk: (id: string, answer: string, presence: string | null) =>
    post<{ ok: true; recorded: string }>(
      `/api/watch-asks/${encodeURIComponent(id)}/answer`,
      presence === null ? { answer } : { answer, presence },
    ),
  extendWatch: (issueNumber: number, environment: string) =>
    post<{ ok: true }>(`/api/issues/${issueNumber}/watch/${encodeURIComponent(environment)}/extend`),
  shareDiscussionEntry: (issueNumber: number, id: string) =>
    post<{ ok: true }>(`/api/discussions/${issueNumber}/entries/${encodeURIComponent(id)}/share`),
  discussWatchOutcome: (issueNumber: number) => post<{ ok: true }>(`/api/discussions/${issueNumber}/watch-outcome`),
  getPlanHistory: (planId: string) => authFetch(`/api/plans/${planId}/history`).then((r) => json<PlanHistory>(r)),
  passValidation: (issueNumber: number, checkIds: string[]) =>
    post<{ ok: true; passed: string[] }>(`/api/issues/${issueNumber}/validation/pass`, { checkIds }),
  setValidation: (
    issueNumber: number,
    checkId: string,
    act:
      | { kind: 'result'; result: 'passed' | 'failed'; note: string }
      | { kind: 'defer'; reason: string }
      | { kind: 'waive'; reason: string }
      | { kind: 'reset' }
      | { kind: 'handover'; to: 'fleet' | 'human' },
  ) => {
    const base = `/api/issues/${issueNumber}/validation/${encodeURIComponent(checkId)}`;
    if (act.kind === 'result') return post<{ ok: true }>(`${base}/result`, { result: act.result, note: act.note });
    if (act.kind === 'defer') return post<{ ok: true }>(`${base}/defer`, { reason: act.reason });
    if (act.kind === 'waive') return post<{ ok: true }>(`${base}/waive`, { reason: act.reason });
    if (act.kind === 'handover') return post<{ ok: true }>(`${base}/handover`, { to: act.to });
    return post<{ ok: true }>(`${base}/reset`);
  },
  reorderUpNext: (origins: string[]) => post<{ ok: true }>('/api/upnext/order', { origins }),
  setPush: (origin: string, pushed: boolean) =>
    post<{ ok: true; pushed: boolean }>('/api/upnext/push', { origin, pushed }),
  setUpNextProfile: (origin: string, profile: string | null) =>
    post<{ ok: true }>('/api/upnext/profile', { origin, profile: profile ?? '' }),
  launchJob: (job: {
    prompt: string;
    title?: string;
    kind?: string;
    branch?: string | null;
    attachments?: JobAttachmentInput[];
  }) => post<{ ok: true }>('/api/jobs', job),
  cancelJob: (id: string) => post<{ ok: true }>(`/api/jobs/${id}/cancel`),
  createSchedule: (schedule: { cron: string; prompt: string; title?: string; kind?: string }) =>
    post<{ ok: true }>('/api/schedules', schedule),
  updateSchedule: (
    id: string,
    patch: { cron?: string; prompt?: string; title?: string; kind?: string; enabled?: boolean },
  ) => post<{ ok: true }>(`/api/schedules/${id}`, patch),
  runSchedule: (id: string) => post<{ ok: true }>(`/api/schedules/${id}/run`),
  deleteSchedule: (id: string) =>
    authFetch(`/api/schedules/${id}`, { method: 'DELETE' }).then((r) => json<{ ok: true }>(r)),
  promoteFinding: (id: string) => post<{ ok: true }>(`/api/findings/${id}/promote`),
  fileFinding: (id: string) => post<{ ok: true }>(`/api/findings/${id}/file`),
  dismissFinding: (id: string) => post<{ ok: true }>(`/api/findings/${id}/dismiss`),

  openPet: (id: string) => post<{ ok: true }>(`/api/pets/${id}/open`, {}),
  feedPet: (id: string, beats: number) => post<{ ok: true }>(`/api/pets/${id}/feed`, { beats }),
  renamePet: (id: string, name: string) => post<{ ok: true }>(`/api/pets/${id}/name`, { name }),
  placePet: (id: string, placed: boolean) => post<{ ok: true }>(`/api/pets/${id}/place`, { placed }),
  blendPet: (id: string) => post<{ ok: true }>(`/api/pets/${id}/blend`, {}),

  completeHumanTask: (id: string, note?: string) =>
    post<{ ok: true }>(`/api/human-tasks/${id}/done`, note === undefined ? undefined : { note }),
  declineHumanTask: (id: string, note: string) => post<{ ok: true }>(`/api/human-tasks/${id}/decline`, { note }),
  closeHumanTaskTicket: (id: string, note?: string) =>
    post<{ ok: true }>(`/api/human-tasks/${id}/close-ticket`, note === undefined ? undefined : { note }),
  dismissHumanTask: (id: string) => post<{ ok: true }>(`/api/human-tasks/${id}/dismiss`),
  decideRecovery: (taskId: string, verdict: RecoveryVerdict) =>
    post<{ ok: true; remaining: number }>(`/api/recovery/${taskId}`, { verdict }),
  checkBuild: () => post<{ ok: true; build: BuildReading }>('/api/upgrade/check'),
  pullProject: () => post<{ ok: true; build: BuildReading }>('/api/project/pull'),
  upgrade: (action: UpgradeAction, opts?: { interrupt?: boolean }) =>
    post<{ ok: true; build: BuildReading }>('/api/upgrade', { action, ...opts }),
  snoozeUpdate: (target: SnoozeTarget) => post<{ ok: true; build: BuildReading }>('/api/upgrade/snooze', { target }),
  startLocalRun: (issue: number, ref?: string) =>
    post<{ ok: true }>('/api/local-run', { issue, ...(ref === undefined ? {} : { ref }) }),
  getLocalQueue: () => authFetch('/api/local-queue').then((r) => json<LocalQueuePayload>(r)),
  queueLocal: (body: { issue: number; kind: 'test' | 'preview' | 'look'; ref?: string; show?: string; why?: string }) =>
    post<{ ok: true }>('/api/local-queue', body),
  removeLocal: (id: string) => post<{ ok: true }>(`/api/local-queue/${encodeURIComponent(id)}/remove`, {}),
  requeueLocal: (id: string) => post<{ ok: true }>(`/api/local-queue/${encodeURIComponent(id)}/requeue`, {}),
  stopLocalQueue: () => post<{ ok: true }>('/api/local-queue/stop', {}),
  pauseLocalQueue: (paused: boolean) => post<{ ok: true }>('/api/local-queue/pause', { paused }),
  reorderLocalQueue: () => post<{ ok: true }>('/api/local-queue/reorder', {}),
  stopLocalRun: () => post('/api/local-run/stop'),
  messageLocalRun: (text: string) => post<{ ok: true }>('/api/local-run/message', { text }),
  refreshLocalRun: () => post<{ ok: true; run: LocalRunView }>('/api/local-run/refresh'),
  validateLocally: (issue: number, opts: { swap?: boolean; refresh?: boolean } = {}) =>
    post<{ ok: true; validation: LocalValidationView }>(`/api/issues/${String(issue)}/validate-locally`, opts),
  cancelLocalValidation: (issue: number) =>
    post<{ ok: true; validation: LocalValidationView }>(`/api/issues/${String(issue)}/validate-locally/cancel`),
  localRunOutput: () => authFetch('/api/local-run/output').then((r) => json<{ lines: string[] }>(r)),
  tenantCommandOutput: (environment: string) =>
    authFetch(`/api/tenant-commands/${encodeURIComponent(environment)}/output`).then((r) =>
      json<TenantCommandOutput>(r),
    ),
  killAgent: (id: string) => post(`/api/agents/${id}/kill`),
  completeAgent: (id: string) => post(`/api/agents/${id}/complete`),
  interruptAgent: (id: string) => post(`/api/agents/${id}/interrupt`),
  liftAgentProfile: (id: string, profile: string) => post(`/api/agents/${id}/profile`, { profile }),
  resumeAgent: (id: string) => post(`/api/agents/${id}/resume`),
  extendStall: (id: string) => post<{ ok: true; expiresAt: string }>(`/api/agents/${id}/extend-stall`),
};
