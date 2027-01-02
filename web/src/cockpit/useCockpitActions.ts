import { useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import type { AppliedFix } from '../view/needsYou.js';
import { goalMove, homeTab, openDrawer } from './place.js';
import { TOWN_NOWHERE } from './townPlace.js';
import { overNeeds } from './needsPlace.js';
import type { CockpitActions } from './actions.js';
import type { useNavigation } from './useNavigation.js';

// → docs/spec/cockpit.md#the-address-bar

type Go = ReturnType<typeof useNavigation>['go'];
type Refresh = (sections: null) => Promise<void>;
type Requery = () => Promise<void>;
type Then = <T>(p: Promise<T>) => Promise<void>;
type Undoable = Map<string, { set?: Record<string, unknown>; clear?: string[] }>;

export function useCockpitActions(
  refresh: Refresh,
  requery: Requery,
  go: Go,
): { actions: CockpitActions; appliedFixes: AppliedFix[] } {
  const [appliedFixes, setAppliedFixes] = useState<AppliedFix[]>([]);
  const undoable = useRef<Undoable>(new Map());
  const actions = useMemo<CockpitActions>(() => {
    const then: Then = (p) => p.then(() => requery());
    return {
      ...cycleActions(then, refresh),
      ...agentActions(then, go),
      ...decisionActions(then),
      ...issueSettingActions(then),
      ...planActions(then),
      ...prActions(then),
      ...watchActions(then, requery),
      ...upNextActions(then),
      ...remoteValidationActions(then),
      ...localRunActions(then),
      ...buildActions(then),
      ...petActions(then),
      ...humanTaskActions(then),
      ...filingActions(then),
      ...placeActions(go),
      ...configFixActions(undoable.current, setAppliedFixes),
      fetchWorkSubtree: (ref) => api.getWorkSubtree(ref),
      listenSend: (item, again) => then(api.listenSend(item, again)),
    };
  }, [refresh, requery, go]);
  return { actions, appliedFixes };
}

function cycleActions(then: Then, refresh: Refresh) {
  return {
    refresh: () => refresh(null),
    pulse: () => then(api.pulse()),
    clearErrors: () => then(api.clearErrors()),
    resetWakeBudget: () => then(api.resetWakeBudget()),
    answerFeatureOrder: (n, answer, by) => then(api.answerFeatureSequence(n, answer, by)),
  } satisfies Partial<CockpitActions>;
}

function agentActions(then: Then, go: Go) {
  return {
    select: (agentId) => go(openDrawer({ agent: agentId })),
    killAgent: (id) => then(api.killAgent(id)),
    completeAgent: (id) => then(api.completeAgent(id)),
    interruptAgent: (id) => api.interruptAgent(id).then(() => undefined),
    liftAgentProfile: (id, profile) => then(api.liftAgentProfile(id, profile)),
    respondAgent: (id, text) => api.respondAgent(id, text).then(() => undefined),
    resumeAgent: (id) => then(api.resumeAgent(id)),
    extendStall: (id) => then(api.extendStall(id)),
  } satisfies Partial<CockpitActions>;
}

function decisionActions(then: Then) {
  return {
    answerEscalation: (id, text) => then(api.answerEscalation(id, text)),
    answerQuestions: (id, answers) => then(api.answerQuestions(id, answers)),
    dismissEscalation: (id, note) => then(api.dismissEscalation(id, note)),
    decideProposal: (id, verdict, note, acknowledged, answers, declined) =>
      then(
        verdict === 'accept'
          ? api.acceptProposal(id, note, acknowledged, answers, declined)
          : api.rejectProposal(id, note),
      ),
    backOutProposal: (id, verdict, note) => then(api.backOutProposal(id, verdict, note)),
    overruleShortfall: (issueNumber, proposalId, text) =>
      then(api.overruleShortfall(issueNumber, text).then(() => api.rejectProposal(proposalId, text))),
    releaseEnvironmentGate: (issueNumber, released, note) =>
      then(api.releaseEnvironmentGate(issueNumber, released, note)),
    decidePermission: (id, allow, note) => then(api.decidePermission(id, allow, note)),
    decideRecovery: (taskId, verdict) => then(api.decideRecovery(taskId, verdict)),
  } satisfies Partial<CockpitActions>;
}

function issueSettingActions(then: Then) {
  return {
    setIssueWatched: (n, watched) => then(api.setIssueWatched(n, watched)),
    setIssueState: (n, state) => then(api.setIssueState(n, state)),
    setGoalPriority: (n, priority) => then(api.setGoalPriority(n, priority)),
    setPush: (origin, pushed) => then(api.setPush(origin, pushed)),
    snoozeGoal: (n, snoozed, until) => then(api.snoozeGoal(n, snoozed, until)),
    liftCooldown: (n, origins) => then(api.liftCooldown(n, origins)),
    setIssueProfile: (n, profile) => then(api.setIssueProfile(n, profile)),
    setIssueParent: (n, parent) => then(api.setIssueParent(n, parent)),
    setIssueAreaPath: (n, areaPath) => then(api.setIssueAreaPath(n, areaPath)),
    setIssueConclusion: (n, verdict) => then(api.setIssueConclusion(n, verdict)),
    setIssueAppraisal: (n, verdict) => then(api.setIssueAppraisal(n, verdict)),
    resolveInvestigation: (n, resolution) => then(api.resolveInvestigation(n, resolution)),
    addInstruction: (n, text) => then(api.addInstruction(n, text)),
    withdrawInstruction: (n, id) => then(api.withdrawInstruction(n, id)),
    dismissRun: (n, note) => then(api.dismissRun(n, note)),
  } satisfies Partial<CockpitActions>;
}

function planActions(then: Then) {
  return {
    replan: (planId, fresh) => then(api.replan(planId, fresh)),
    setPartProfile: (planId, slug, profile) => then(api.setPartProfile(planId, slug, profile)),
    restartPart: (planId, slug) => then(api.restartPart(planId, slug)),
    regroupPlan: (planId, groups) => then(api.regroupPlan(planId, groups)),
  } satisfies Partial<CockpitActions>;
}

function prActions(then: Then) {
  return {
    setPrWatched: (n, watched) => then(api.setPrWatched(n, watched)),
    setStackLanding: (ref, landing) => then(api.setStackLanding(ref, landing)),
    reopenThread: (prNumber, threadId, reopened) => then(api.reopenPrThread(prNumber, threadId, reopened)),
    assignPr: (prNumber, personId, name) => then(api.assignPr(prNumber, personId, name)),
    searchAssignees: (query) => api.searchAssignees(query),
    declineAssignPr: (prNumber) => then(api.declineAssignPr(prNumber)),
    closeBotPr: (prNumber) => then(api.closeBotPr(prNumber)),
    unclaimBotPr: (prNumber) => then(api.unclaimBotPr(prNumber)),
  } satisfies Partial<CockpitActions>;
}

function watchActions(then: Then, requery: Requery) {
  return {
    acceptWatch: (issueNumber) => then(api.acceptWatch(issueNumber)),
    sendBackWatch: (issueNumber, words) => then(api.sendBackWatch(issueNumber, words)),
    saveWatchCheck: async (issueNumber, check) => {
      const { dryRun } = await api.saveWatchCheck(issueNumber, check);
      await requery();
      return dryRun;
    },
    deleteWatchCheck: (issueNumber, checkId) => then(api.deleteWatchCheck(issueNumber, checkId)),
    extendWatch: (issueNumber, environment) => then(api.extendWatch(issueNumber, environment)),
    answerWatchAsk: (id, answer, presence) => then(api.answerWatchAsk(id, answer, presence)),
    discussWatchOutcome: (issueNumber) => then(api.discussWatchOutcome(issueNumber)),
    setValidation: (issueNumber, checkId, act) => then(api.setValidation(issueNumber, checkId, act)),
    passValidation: (issueNumber, checkIds) => then(api.passValidation(issueNumber, checkIds)),
  } satisfies Partial<CockpitActions>;
}

function upNextActions(then: Then) {
  return {
    reorderUpNext: (origins) => then(api.reorderUpNext(origins)),
    setUpNextProfile: (origin, profile) => then(api.setUpNextProfile(origin, profile)),
  } satisfies Partial<CockpitActions>;
}

function remoteValidationActions(then: Then) {
  return {
    ruleRemoteQuery: (issueNumber, environment, rowId, accept) =>
      then(api.ruleRemoteQuery(issueNumber, environment, rowId, accept)),
    selectRemoteRow: (issueNumber, environment, rowId, selected) =>
      then(api.selectRemoteRow(issueNumber, environment, rowId, selected)),
    setUpRemoteSheet: (issueNumber, environment) => then(api.setUpRemoteSheet(issueNumber, environment)),
    cancelRemoteRun: (issueNumber, environment) => then(api.cancelRemoteRun(issueNumber, environment)),
    giveRemoteOk: (issueNumber, environment) => then(api.giveRemoteOk(issueNumber, environment)),
    withdrawRemoteOk: (issueNumber, environment) => then(api.withdrawRemoteOk(issueNumber, environment)),
    markRemoteNotHere: (issueNumber, environment, note) => then(api.markRemoteNotHere(issueNumber, environment, note)),
    reseedRemoteTenant: (issueNumber, environment) => then(api.reseedRemoteTenant(issueNumber, environment)),
    tenantCommandOutput: (environment) => api.tenantCommandOutput(environment),
  } satisfies Partial<CockpitActions>;
}

function localRunActions(then: Then) {
  return {
    startLocalRun: (issueNumber, ref) => then(api.startLocalRun(issueNumber, ref)),
    stopLocalRun: () => then(api.stopLocalRun()),
    messageLocalRun: (text) => api.messageLocalRun(text).then(() => undefined),
    refreshLocalRun: () => then(api.refreshLocalRun()),
    localRunOutput: () => api.localRunOutput().then((r) => r.lines),
    validateLocally: (issueNumber, opts) => then(api.validateLocally(issueNumber, opts)),
    cancelLocalValidation: (issueNumber) => then(api.cancelLocalValidation(issueNumber)),
  } satisfies Partial<CockpitActions>;
}

function buildActions(then: Then) {
  return {
    upgrade: (action, opts) => then(api.upgrade(action, opts)),
    checkBuild: () => then(api.checkBuild()),
    pullProject: () => then(api.pullProject()),
    snoozeUpdate: (target) => then(api.snoozeUpdate(target)),
  } satisfies Partial<CockpitActions>;
}

function petActions(then: Then) {
  return {
    openPet: (id) => then(api.openPet(id)),
    feedPet: (id, beats) => then(api.feedPet(id, beats)),
    renamePet: (id, name) => then(api.renamePet(id, name)),
    placePet: (id, placed) => then(api.placePet(id, placed)),
    blendPet: (id) => then(api.blendPet(id)),
  } satisfies Partial<CockpitActions>;
}

function humanTaskActions(then: Then) {
  return {
    completeHumanTask: (id, note) => then(api.completeHumanTask(id, note)),
    declineHumanTask: (id, note) => then(api.declineHumanTask(id, note)),
    closeHumanTaskTicket: (id, note) => then(api.closeHumanTaskTicket(id, note)),
    dismissHumanTask: (id) => then(api.dismissHumanTask(id)),
  } satisfies Partial<CockpitActions>;
}

function filingActions(then: Then) {
  return {
    raiseBug: (n, summary, title) => then(api.raiseBug(n, summary, title)),
    loadFaultReports: () => api.faultReports(),
  } satisfies Partial<CockpitActions>;
}

function placeActions(go: Go) {
  return {
    viewPlan: (planId) => go({ plan: planId, planRegroup: false }),
    regroupPlanView: (on) => go({ planRegroup: on }),
    viewRetro: (issueRef) => go(openDrawer({ retro: issueRef })),
    hatchEgg: (id) => go({ hatch: id }),
    viewScratchpad: (issueRef) => go(openDrawer({ scratchpad: issueRef })),
    openConfig: (where) => go({ tab: 'config', goal: null, ...where }),
    openInsights: () => go({ tab: 'insights', goal: null, insightsQuestion: null, insightsKind: null }),
    openInsightsQuestion: (insightsQuestion) =>
      go({ tab: 'insights', goal: null, insightsQuestion, insightsKind: null }),
    openInsightsKind: (insightsKind) => go({ tab: 'insights', goal: null, insightsQuestion: null, insightsKind }),
    selectGoal: (ref) => go((current) => goalMove(current, ref)),
    openGoalPane: (ref, pane) => go((current) => ({ ...goalMove(current, ref), goalTab: pane })),
    selectPr: (prNumber) =>
      go((current) =>
        prNumber === null ? { pr: null } : { ...overNeeds(current.tab), pr: prNumber, tab: homeTab(current.tab) },
      ),
    openPanel: (panel) => go({ panel }),
    openTab: (next) => go({ tab: next, ...TOWN_NOWHERE, ...(next === 'features' ? { featureCard: null } : {}) }),
    setTown: (next) => go({ tab: 'town', ...next }),
    openFeature: (featureCard) => go({ tab: 'features', featureCard, panel: null }),
    setTicketQuery: (next) => go(next),
    setFeatureQuery: (next) => go(next),
    showBlendedPets: (petsBlended) => go({ petsBlended }),
    filterFeed: (feedGoal) =>
      go({
        tab: 'feed',
        goal: null,
        pr: null,
        feedGoal,
        orchView: feedGoal === null ? 'cycles' : 'feed',
        orchTrace: null,
      }),
    openOrchestrator: (orchView) => go({ tab: 'feed', goal: null, pr: null, feedGoal: null, orchView }),
    openSources: (sourceView) => go({ tab: 'inbox', goal: null, pr: null, sourceView }),
    openCycle: (orchCycle) => go({ tab: 'feed', orchView: 'cycles', orchCycle }),
    openTrace: (orchTrace) => go({ tab: 'feed', goal: null, pr: null, agent: null, orchView: 'trace', orchTrace }),
    openSupervisor: (goal, supervisorView) =>
      go((current) => ({
        ...goalMove(current, `issue:${goal}`),
        goalTab: 'supervisor',
        supervisorView,
        supervisorSession: null,
      })),
    setSupervisorView: (supervisorView, supervisorSession = null) => go({ supervisorView, supervisorSession }),
    setNeeds: (next) => go(next),
    openSearch: (text) => go({ search: text }),
    openAsk: (id) => go({ tab: 'needs', needsAsk: id, needsFolded: false }),
    openPrStop: (prNumber) => go(prNumber === null ? { prsOpen: null } : { tab: 'prs', pr: null, prsOpen: prNumber }),
    openErrors: (where) => go({ tab: 'errors', goal: null, pr: null, ...where }),
    setFeatureMode: (featureMode) => go({ featureMode }),
    setWatchFilter: (watchFilter) => go({ watchFilter }),
    setInsightsScope: (insightsScope) => go({ insightsScope }),
    pickOutcome: (outcome) => go({ outcome }),
    collapseFeature: (issueNumber, collapsed) =>
      go((current) => ({
        collapsed: collapsed ? [...current.collapsed, issueNumber] : current.collapsed.filter((n) => n !== issueNumber),
      })),
    openGoalSection: (section, open) =>
      go((current) => ({
        goalOpen: open
          ? [...current.goalOpen.filter((name) => name !== section), section].sort((a, b) => a.localeCompare(b))
          : current.goalOpen.filter((name) => name !== section),
        goalShut: open
          ? current.goalShut.filter((name) => name !== section)
          : [...current.goalShut.filter((name) => name !== section), section].sort((a, b) => a.localeCompare(b)),
      })),
    openGoalTab: (tab) => go({ goalTab: tab }),
    filterDiscussion: (next) => go(next),
    openRemoteSheet: (environment) => go({ sheetEnvironment: environment }),
  } satisfies Partial<CockpitActions>;
}

function configFixActions(undoable: Undoable, setAppliedFixes: (update: (rows: AppliedFix[]) => AppliedFix[]) => void) {
  return {
    applyConfigFix: async (checkId, set) => {
      const config = await api.getConfig();
      const paths = Object.keys(set);
      const previous: Record<string, unknown> = {};
      const clear: string[] = [];
      for (const path of paths) {
        const entry = config.groups.flatMap((group) => group.entries).find((e) => e.path === path);
        if (entry === undefined || entry.isDefault) clear.push(path);
        else previous[path] = entry.value;
      }
      await api.saveConfig({ set, baseline: config.revision });
      undoable.set(checkId, {
        ...(Object.keys(previous).length > 0 ? { set: previous } : {}),
        ...(clear.length > 0 ? { clear } : {}),
      });
      setAppliedFixes((rows) => [
        ...rows.filter((row) => row.checkId !== checkId),
        {
          checkId,
          summary: paths.map((path) => `${path} = ${JSON.stringify(set[path])}`).join(', '),
          file: config.file,
        },
      ]);
    },
    undoConfigFix: async (checkId) => {
      const edits = undoable.get(checkId);
      if (edits === undefined) return;
      const config = await api.getConfig();
      await api.saveConfig({ ...edits, baseline: config.revision });
      undoable.delete(checkId);
      setAppliedFixes((rows) => rows.filter((row) => row.checkId !== checkId));
    },
    dismissConfigFix: (checkId) => {
      undoable.delete(checkId);
      setAppliedFixes((rows) => rows.filter((row) => row.checkId !== checkId));
    },
  } satisfies Partial<CockpitActions>;
}
