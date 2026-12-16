import type {
  Agent,
  AppState,
  CockpitEnvironment,
  GoalAgentsPayload,
  TaskSummary,
  CockpitDecision,
  Escalation,
  Issue,
  OpenPullRequest,
  PlanPart,
  PlanView,
  PullRequest,
  EnvironmentGateRelease,
  FeatureSequence,
  GoalEnvironmentReachView,
  GoalGroupReach,
  GoalLandingReach,
  GoalWatch,
  GoalWatchView,
  WatchAskView,
  RemoteSheetView,
  ValidationCheckView,
  ValidationPlanRecord,
  ValidationResourceView,
  WatchOutcome,
  WatchPlanRecord,
} from '../types.js';
import type { PartGroup } from '../types.js';
import { PART_GROUP } from './partGroups.js';
import { partStall, stallIndex, withPush, type PartStall } from './partStall.js';
import type { NeedKind, NeedRow } from './needsYou.js';
import { orphanOf } from './orphanGoal.js';
import { isProposed } from './watchChecks.js';
import { belongsToGoal, closedPrs, goalIssue, ownsPr, reachesGoal } from './goalRefs.js';
import {
  closeStage,
  flaggedLocally,
  planStage,
  askStage,
  validationStage,
  watchStage,
  type GoalStage,
  type GoalStageTone,
} from './goalStages.js';
import { settledCount, splitChecks } from './validationChecks.js';
import { goalSupervision, isObligation, paneDrawn, supervisorStage, type GoalSupervision } from './goalPaneRules.js';

// → docs/spec/cockpit.md

export interface GoalPartView {
  part: PlanPart;
  group: PartGroup;
  agentId: string | null;
  agentLive: boolean;
  /** Why it is not moving; null while it is. → docs/spec/cockpit.md#what-a-part-is-waiting-on */
  stall: PartStall | null;
  push?: { key: string; on: boolean } | null;
}

interface GoalAgentView {
  agent: Agent;
  onPr: number | null;
  title: string | null;
}

export interface GoalTrack {
  merged: number;
  now: number;
  held: number;
  waiting: number;
  total: number;
}

export interface GoalPageView extends GoalSupervision {
  issue: Issue;
  needs: NeedRow[];
  plan: PlanView | null;
  parts: GoalPartView[];
  retiredParts: PlanPart[];
  openPullRequests: OpenPullRequest[];
  closedPullRequests: PullRequest[];
  agents: GoalAgentView[];
  decisions: CockpitDecision[];
  checks: ValidationCheckView[];
  /** The goal's validation plan record — the plan's hint, and the planner's account of the set. */
  checkPlan: ValidationPlanRecord | null;
  checkResources: ValidationResourceView[];
  environments: GoalEnvironmentReachView[];
  /** The declared groups those rows are read in, rolled up on the server. */
  groups: GoalGroupReach[];
  /** Every landing this goal owns, with each environment's verdict on it. */
  landings: GoalLandingReach[];
  /** Merges counted against this goal that are no landing yet, by pull request number. */
  unattributed: number[];
  gateHold: string | null;
  gateRelease: EnvironmentGateRelease | null;
  remoteSheets: RemoteSheetView[];
  watches: GoalWatchView[];
  /** The readings only a person can take on this goal, still asked for. */
  watchAsks: WatchAskView[];
  /** The watch rolled up to one answer; null where this goal has no watch to answer. */
  watchOutcome: WatchOutcome | null;
  signals: GoalWatch[];
  /** The assessor's watch record: its note, its emptyReason, and whether it is accepted. */
  watchPlan: WatchPlanRecord | null;
  sequence: FeatureSequence | null;
  /**
   * Which environment carries each obligation, from the deployment's own declaration rather
   * than this goal's reach rows. The tab row is the deployment's shape and must not change
   * between two goals on it. → docs/spec/cockpit.md#the-panes
   */
  obligations: GoalObligations;
  /** The tracker can give a work item a parent and an area path, which the Ask tab then checks for. */
  placesWorkItems: boolean;
  /** `discussionsDir` is set, so the row carries a Discussion tab. → docs/spec/discussions.md#in-the-cockpit */
  discussions: boolean;
}

/** The environments carrying each obligation, in promotion order. Empty where none does. */
type GoalObligations = Record<ObligationTab, string[]>;

/**
 * Who owes what, read off the environment list. An environment declares what arriving there
 * *means* — `arrival.opens` and a `watch` block — and that declaration is the whole of what
 * places an obligation, so a deployment that validates on test and watches production says so
 * in its config and nowhere else.
 *
 * An environment that carries more than one gate is named on each tab it carries: the tabs are
 * obligations, and one place can owe several.
 * → docs/spec/cockpit.md#the-panes
 *
 * @public the seam the goal page's tab row is derived from
 */
export function goalObligations(environments: readonly CockpitEnvironment[]): GoalObligations {
  return {
    validate: environments.filter((e) => e.opens.includes('validate')).map((e) => e.name),
    close: environments.filter((e) => e.opens.includes('close_out')).map((e) => e.name),
    watch: environments.filter((e) => e.watched).map((e) => e.name),
  };
}

export function buildGoalPage(
  state: AppState,
  ref: string,
  needs: readonly NeedRow[],
  history: GoalAgentsPayload | null = null,
): GoalPageView | null {
  const issue = goalIssue(state, ref);
  if (!issue) return null;

  const staffing = goalStaffing(state, ref, history);
  const plan = (state.plans ?? []).find((p) => p.originRef === ref) ?? null;
  const planParts = (state.planParts ?? []).filter((p) => plan !== null && p.planId === plan.id);
  const parts = goalParts(state, ref, plan, planParts, staffing);
  const retiredParts = planParts.filter((p) => p.status === 'retired').sort((a, b) => a.seq - b.seq);

  const partPrs = new Set(
    [...parts.map((p) => p.part), ...retiredParts].flatMap((p) => (p.prNumber === null ? [] : [p.prNumber])),
  );

  return {
    issue,
    needs: needs.filter((n) => n.goalRef === ref),
    plan,
    parts,
    retiredParts,
    openPullRequests: state.world.pullRequests.filter((pr) => ownsPr(pr, issue, partPrs)),
    closedPullRequests: closedPrs(state).filter((pr) => ownsPr(pr, issue, partPrs)),
    agents: staffing.goalAgents.map<GoalAgentView>((agent) => {
      const origin = staffing.originOf(agent);
      const pr = origin === null ? null : /^pr:(\d+)$/.exec(origin);
      return {
        agent,
        onPr: pr === null ? null : Number(pr[1]),
        title: staffing.tasksById.get(agent.taskId)?.title ?? null,
      };
    }),
    ...goalCheckRecords(state, ref),
    ...goalReach(state, ref),
    ...goalWatchRecords(state, ref),
    sequence: goalSequence(state, issue),
    obligations: goalObligations(state.config.environments),
    placesWorkItems: state.config.canPlaceWorkItem,
    discussions: state.config.discussions,
    ...goalSupervision(state, ref),
  };
}

interface GoalStaffing {
  tasksById: Map<string, TaskSummary>;
  originOf: (agent: Agent) => string | null;
  goalAgents: Agent[];
}

function goalStaffing(state: AppState, ref: string, history: GoalAgentsPayload | null): GoalStaffing {
  const tasksById = new Map<string, TaskSummary>(
    [...(history?.ref === ref ? history.tasks : []), ...state.tasks].map((t) => [t.id, t]),
  );
  const originOf = (agent: Agent): string | null => tasksById.get(agent.taskId)?.originRef ?? null;
  const onGoal = new Map<string, Agent>();
  for (const agent of [
    ...state.agents.filter((a) => reachesGoal(state, originOf(a), ref)),
    ...(history?.ref === ref ? history.agents : []),
  ]) {
    onGoal.set(agent.id, agent);
  }
  const goalAgents = [...onGoal.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return { tasksById, originOf, goalAgents };
}

function goalParts(
  state: AppState,
  ref: string,
  plan: PlanView | null,
  planParts: readonly PlanPart[],
  { goalAgents, originOf }: GoalStaffing,
): GoalPartView[] {
  const index = stallIndex(state);
  return planParts
    .flatMap<GoalPartView>((part) => {
      const group = PART_GROUP[part.status];
      if (!group) return [];
      const origins = new Set([`${ref}:part:${part.slug}`, ...(part.prNumber === null ? [] : [`pr:${part.prNumber}`])]);
      const on = goalAgents.filter((a) => origins.has(originOf(a) ?? ''));
      const agent = on.find((a) => a.endedAt === null) ?? on[0];
      const agentLive = agent !== undefined && agent.endedAt === null;
      const stall = partStall(state, index, plan, part, agentLive, planParts, origins);
      return [{ part, group, agentId: agent?.id ?? null, agentLive, ...withPush(state, ref, part, stall, agentLive) }];
    })
    .sort((a, b) => a.part.seq - b.part.seq);
}

function goalCheckRecords(
  state: AppState,
  ref: string,
): Pick<GoalPageView, 'decisions' | 'checks' | 'checkPlan' | 'checkResources'> {
  return {
    decisions: state.decisions.filter((d) => belongsToGoal(d.subjectRef, ref)),
    checks: (state.validationChecks ?? []).filter((c) => c.originRef === ref),
    checkPlan: (state.validationPlans ?? []).find((r) => r.originRef === ref) ?? null,
    checkResources: (state.validationResources ?? []).filter((r) => r.originRef === ref),
  };
}

function goalReach(
  state: AppState,
  ref: string,
): Pick<GoalPageView, 'environments' | 'groups' | 'landings' | 'unattributed' | 'gateHold' | 'gateRelease'> {
  return reachFields((state.environmentReach ?? []).find((e) => e.goalRef === ref));
}

/** A goal's reach record as the page reads it, defaulted where the goal has none. */
export function reachFields(
  reach: AppState['environmentReach'][number] | undefined,
): Pick<GoalPageView, 'environments' | 'groups' | 'landings' | 'unattributed' | 'gateHold' | 'gateRelease'> {
  return {
    environments: reach?.environments ?? [],
    groups: reach?.groups ?? [],
    landings: reach?.landings ?? [],
    unattributed: reach?.unattributed ?? [],
    gateHold: reach?.gateHold ?? null,
    gateRelease: reach?.released ?? null,
  };
}

function goalWatchRecords(
  state: AppState,
  ref: string,
): Pick<GoalPageView, 'remoteSheets' | 'watches' | 'watchAsks' | 'watchOutcome' | 'signals' | 'watchPlan'> {
  return {
    remoteSheets: (state.remoteSheets ?? []).filter((s) => s.goalRef === ref),
    watches: (state.goalWatchWindows ?? []).filter((w) => w.goalRef === ref),
    watchAsks: (state.watchAsks ?? []).filter((a) => a.goalRef === ref),
    watchOutcome: (state.goalWatchOutcomes ?? []).find((o) => o.goalRef === ref) ?? null,
    signals: (state.goalWatches ?? []).filter((w) => w.originRef === ref),
    watchPlan: (state.watchPlans ?? []).find((r) => r.goalRef === ref) ?? null,
  };
}

function goalSequence(state: AppState, issue: Issue): FeatureSequence | null {
  const parent = issue.parent?.number;
  if (parent === undefined) return null;
  const row = (state.featureSequences ?? []).find((s) => s.originRef === `issue:${parent}`);
  return row?.status === 'accepted' ? row : null;
}

/**
 * Every part of this goal has reached an environment. The only state in which a sheet,
 * a watch or a gate exists: `rollUpReach` answers `reached` only when every landing the
 * goal owes has been read as present, and `newArrivals` skips everything else.
 */
function arrived(page: GoalPageView): boolean {
  return page.environments.some((e) => e.status === 'reached');
}

export function reachCount(env: GoalEnvironmentReachView): string {
  const count = `${env.landed}/${env.total}`;
  if (env.unplaced === 0) return count;
  const merges = env.unplaced === 1 ? 'merge' : 'merges';
  return `${count} · ${env.unplaced} ${merges} not on the integration branch`;
}

export const GOAL_SECTIONS = [
  'validation',
  'localValidation',
  'remoteValidation',
  'signals',
  'sequence',
  'environments',
  'tail',
  'record',
] as const;

export type GoalSection = (typeof GOAL_SECTIONS)[number];

export function goalSectionsOpen(page: GoalPageView): Record<GoalSection, boolean> {
  const live = livePageChecks(page);
  return {
    /* `live`, never `page.checks`: a superseded row is one the plan has already
       moved past, so a goal whose only started check was superseded has nothing
       live to show and the card opening on it reports work nobody can act on. */
    validation: (shipped(page) && live.length > 0) || live.some((c) => c.state !== 'unrun'),
    localValidation: page.issue.localValidation !== null,
    remoteValidation: page.remoteSheets.length > 0,
    signals: (shipped(page) && page.signals.length > 0) || page.signals.some(isProposed),
    environments: page.environments.some((e) => e.status !== 'absent'),
    sequence: false,
    tail: tailBegun(page),
    record: false,
  };
}

/**
 * The ask carrying this goal's plan verdict, while the plan is still waiting on one —
 * or null wherever there is nothing to decide here.
 *
 * It is read off the plan's own status and the escalation's `planId` rather than
 * off the row's kind alone, because a `plan` ask is also what a *change* to a
 * running plan is raised as, and that one is not this verdict. The plan
 * card answers it, so this is also what the page takes out of the asks it draws
 * elsewhere. → docs/spec/cockpit.md#the-verdict-where-the-plan-was-read
 *
 * @public the seam the goal page reads to draw the verdict beside the plan
 */
export function planVerdictAsk(page: GoalPageView, escalations: readonly Escalation[]): NeedRow | null {
  const plan = page.plan;
  if (plan === null || plan.status !== 'awaiting_approval') return null;
  return (
    page.needs.find((row) => {
      if (row.kind !== 'plan') return false;
      const planId = escalations.find((e) => e.id === row.id)?.context.planId;
      return typeof planId === 'string' && planId === plan.id;
    }) ?? null
  );
}

/**
 * The goal's asks, split into the ones the open pane owns and the ones that stay
 * a row above the navigation.
 *
 * An ask drawn in the pane it is about is drawn **in full**: the row was one line
 * of 13px over a pane whose own primary button is filled and three times its size,
 * and the control nothing is waiting on was winning every page. In its own pane
 * the ask is the pane's first card, so what needs the operator is what they read
 * first.
 *
 * Three rows are never in that set. The parent ask is drawn by the band at the
 * top of the Ask pane; the plan's verdict is drawn by the plan card; and an
 * ask about the goal as a whole — a profile answer, an intake, the fleet's own
 * config — belongs to no pane at all and can only be a row. The last two keep the
 * line, which is why the line has to carry its own weight wherever it is drawn;
 * the parent ask is no line at all, and the Ask tab's dot is what announces it.
 * → docs/spec/cockpit.md#an-ask-is-the-loudest-thing-on-its-page
 *
 * @public the seam the goal page draws both sets from
 */
export function splitGoalAsks(
  page: GoalPageView,
  escalations: readonly Escalation[],
  tab: GoalTab,
): { inPane: NeedRow[]; lines: NeedRow[]; below: Map<string, string> } {
  const onPlanCard = tab === 'plan' ? planVerdictAsk(page, escalations) : null;
  const inPane: NeedRow[] = [];
  const lines: NeedRow[] = [];
  const below = new Map<string, string>();
  for (const row of page.needs) {
    if (row.placementField === 'parent') continue;
    lines.push(row);
    if (row.id === onPlanCard?.id) below.set(row.id, GOAL_ANCHOR.plan);
    else if (GOAL_ASK_TAB[row.kind] === tab) {
      inPane.push(row);
      below.set(row.id, PANE_ASKS_ANCHOR);
    }
  }
  return { inPane, lines, below };
}

export const PANE_ASKS_ANCHOR = 'cn-paneasks';

function workStarted(page: GoalPageView): boolean {
  return page.plan !== null || page.openPullRequests.length > 0 || page.agents.length > 0;
}

function shipped(page: GoalPageView): boolean {
  return page.environments.some((e) => e.status === 'reached' || e.status === 'partial');
}

export function livePageChecks(page: GoalPageView): ValidationCheckView[] {
  return splitChecks(page.checks).live;
}

export function checkTally(page: GoalPageView): { live: number; settled: number } {
  const live = livePageChecks(page);
  return { live: live.length, settled: settledCount(live) };
}

function tailBegun(page: GoalPageView): boolean {
  const { issue } = page;
  return issue.state !== 'open' || Boolean(issue.delivery) || Boolean(issue.shortfall) || Boolean(issue.retrospective);
}

export const GOAL_TABS = ['ask', 'discussion', 'plan', 'validate', 'close', 'watch', 'supervisor'] as const;

export type GoalTab = (typeof GOAL_TABS)[number];

/**
 * The tabs that are obligations rather than places, in the order they come due. Each names the
 * environment that carries it, and a deployment that declares none still owes its checks and its
 * close-out.
 *
 * Subtracted from `GOAL_TABS` rather than listed a second time: a tab added to the row is an
 * obligation unless it is named here, so `GoalObligations` stops compiling until a new one is
 * placed on one side of that line deliberately. → docs/spec/cockpit.md#the-panes
 */
export type ObligationTab = Exclude<GoalTab, 'ask' | 'discussion' | 'plan' | 'supervisor'>;

/* A tab's id is its label, lower case: the pane the label says is the pane
   `?pane=` names and the pane `GOAL_TAB_OF` maps a section to. The two drifted
   once — the row said "Checks" while every id under it said `validation` — and
   an id that disagrees with the word on the control is a rename nobody can grep
   for. → docs/spec/cockpit.md#the-panes */
const GOAL_TAB_LABEL: Record<GoalTab, string> = {
  ask: 'Ask',
  discussion: 'Discussion',
  plan: 'Plan',
  validate: 'Validate',
  close: 'Close',
  watch: 'Watch',
  supervisor: 'Supervisor',
};

/**
 * Which pane each foldable section lives behind. The page's own map rather than
 * the console's, because a press that names a card and the tab that card is
 * drawn behind must never disagree: a jump that landed on a card behind a pane
 * nobody had opened would be a control that appears to do nothing.
 * → docs/spec/cockpit.md#the-panes
 */
export const GOAL_TAB_OF: Record<GoalSection, GoalTab> = {
  sequence: 'ask',
  /* All three are the same obligation seen at three distances: the set of checks,
     the local run that answers some of them by hand, and the sheet an environment's
     run answers the rest from — a sheet row carries a check's `sourceId` and writes
     its outcome back onto that check. One list, so one pane.
     → docs/spec/remote-validation.md */
  validation: 'validate',
  localValidation: 'validate',
  remoteValidation: 'validate',
  /* Reaching an environment is what the close-out is owed against, and the record an
     operator reads when closing is beside it rather than a stage of its own. */
  environments: 'close',
  tail: 'close',
  record: 'close',
  signals: 'watch',
};

/**
 * The panes this deployment draws, in order. Every one but `watch` is always drawn — a
 * deployment with no environments still owes its checks and its close-out, and a row that
 * gained and lost columns between two goals could not be aimed at from memory. `watch` is
 * the one obligation nothing owes unless an environment declares a `watch` block, and a tab
 * for a window that can never open is a stage the goal can never reach. `supervisor` is drawn only
 * where supervisors decide, and is a place rather than an obligation.
 * → docs/spec/cockpit.md#the-panes, docs/spec/feed.md#in-the-cockpit
 */
export function goalPanes(page: GoalPageView): GoalTab[] {
  return GOAL_TABS.filter((tab) => paneDrawn(page, tab));
}

export function pickedGoalTab(page: GoalPageView, picked: GoalTab | null): GoalTab | null {
  return picked !== null && goalPanes(page).includes(picked) ? picked : null;
}

/**
 * The pane a section is actually drawn behind on *this* deployment. `GOAL_TAB_OF` says
 * where it belongs; this is that answer folded onto a pane the row draws. No card may
 * vanish because a deployment declared no watch — the signals are still the goal's, and
 * folded into `close` they land where an operator finishing a goal is already reading.
 * → docs/spec/cockpit.md#the-panes
 */
export function goalPaneOf(page: GoalPageView, section: GoalSection): GoalTab {
  const tab = GOAL_TAB_OF[section];
  return goalPanes(page).includes(tab) ? tab : 'close';
}

/**
 * The element id each jumpable card carries, beside the pane map for the same reason
 * that map is here: a press that names a card and a press that names the pane the card
 * is drawn in must not be able to disagree.
 *
 * Keyed on the **card**, never on the tab: a pane holds several of these — `close` draws
 * the environments, the tail and the record — and an anchor keyed on the pane could only
 * name one of them. `plan` is the card the plan's verdict is drawn on, which is why an ask
 * on the rail can name it.
 *
 * @public read by the goal page's own jumps and by the asks that lead to a card
 */
export const GOAL_ANCHOR: Record<'plan' | 'validation' | 'environments' | 'tail', string> = {
  plan: 'cn-plan',
  validation: 'cn-validation',
  environments: 'cn-environments',
  tail: 'cn-tail',
};

/**
 * Which environment an obligation pane is showing. The operator's pick when it carries this
 * obligation — a pick made on one tab must not scope another tab to an environment that does
 * not owe it — then the furthest one this goal has reached, then the first declared.
 *
 * Null where no environment carries the obligation at all, which is the deployment saying
 * this one is a person's: the pane draws every goal-wide card and nothing environment-scoped.
 * → docs/spec/cockpit.md#the-panes
 *
 * @public the seam each obligation pane scopes its cards through
 */
export function obligationEnvironment(page: GoalPageView, tab: ObligationTab, picked: string | null): string | null {
  const names = page.obligations[tab];
  const reached = page.environments.filter((e) => e.status === 'reached').map((e) => e.environment);
  return names.find((n) => n === picked) ?? [...names].reverse().find((n) => reached.includes(n)) ?? names[0] ?? null;
}

interface ObligationChoice {
  name: string;
  status: GoalEnvironmentReachView['status'] | null;
}

/** Empty where fewer than two environments carry the obligation: one is named on the tab already. */
export function obligationChoices(page: GoalPageView, tab: ObligationTab): ObligationChoice[] {
  const names = page.obligations[tab];
  if (names.length < 2) return [];
  return names.map((name) => ({
    name,
    status: page.environments.find((e) => e.environment === name)?.status ?? null,
  }));
}

export interface GoalTabOpening {
  tab: GoalTab;
  why: string;
}

/**
 * Which pane the page opens on when the operator has not picked one, and the
 * sentence that says why. Read top to bottom, first answer wins: the order *is*
 * the rule, and each arm names a state some other surface already draws.
 *
 * It decides the landing only. The moment an operator picks a tab the pick is on
 * `Place` and this is not consulted again — a goal that lands in an environment
 * while somebody is reading its plan must not take the pane out from under them.
 * → docs/spec/cockpit.md#which-pane-opens
 */
export function goalTabOpening(page: GoalPageView): GoalTabOpening {
  if (settled(page)) return { tab: 'close', why: 'this goal is finished — the record is what the page is for now' };
  if (page.gateHold !== null) return { tab: 'close', why: 'a gate is holding this goal short of an environment' };
  if (page.openPullRequests.some((pr) => pr.attention.status === 'you'))
    return { tab: 'plan', why: 'a pull request is in your court' };
  if (page.issue.validation?.state === 'flagged' || flaggedLocally(page))
    return { tab: 'validate', why: 'the check plan is not settled' };
  /* An arrival opens two obligations at once, and which of them is live is which one has
     something in it: the sheet is assembled *by* the arrival, so where there is one the
     checks are the question and the close-out is waiting on their answer. */
  if (arrived(page) && validationBegun(page))
    return { tab: 'validate', why: 'every part has arrived and its checks are what is outstanding' };
  if (arrived(page)) return { tab: 'close', why: 'every part has reached an environment' };
  if (validationBegun(page)) return { tab: 'validate', why: 'the work is merged and its checks have begun' };
  if (workStarted(page)) return { tab: 'plan', why: 'there is a plan, a pull request or an agent on this goal' };
  return { tab: 'ask', why: 'nothing has been planned yet, so the ask is the page' };
}

export interface GoalLanding {
  ref: string;
  opening: GoalTabOpening;
}

/**
 * The landing this visit is holding, given the one it was holding before.
 *
 * {@link goalTabOpening} is a reading of live state, so a page that calls it on every
 * render has no landing at all: a pull request arriving in the operator's court, a
 * gate closing or an environment landing each re-answer it and move the pane out from
 * under whoever is reading. This is the "it decides the landing only" half of that
 * rule, held here rather than in the component so the holding *is* the tested part —
 * the component's `useRef` only carries the answer between renders.
 *
 * A different goal lands again, which is the point of keying on the ref. The sentence
 * is held with the tab, because a `why` re-read against a reading the tab no longer
 * answers is the title explaining a pane the operator is not on.
 * → docs/spec/cockpit.md#which-pane-opens
 */
export function goalLanding(held: GoalLanding | null, ref: string, page: GoalPageView): GoalLanding {
  if (held !== null && held.ref === ref) return held;
  return { ref, opening: goalTabOpening(page) };
}

/**
 * Which pane an ask belongs to, or null for one that is about the goal as a
 * whole rather than any stage of it. Total over {@link NeedKind}, like the
 * rail's own tables, so a new kind is placed deliberately rather than
 * inheriting whatever the last one meant.
 *
 * Every ask is drawn the same way — a row above the navigation — so what this
 * map decides is the dot: an ask with a pane puts one on that pane's nav entry,
 * and one about the goal as a whole puts none anywhere. The row says there is
 * something; the dot says which stage it is about.
 *
 * It is also what a press on the ask carries with it, so the pane the dot is on
 * and the pane the press lands on cannot disagree.
 * → docs/spec/cockpit.md#an-ask-that-asks-for-work-draws-the-work
 */
export const GOAL_ASK_TAB: Record<NeedKind, GoalTab | null> = {
  assigned: 'plan',
  assign: 'plan',
  bot_pr: 'plan',
  bench: 'plan',
  burn: 'plan',
  escalation: 'plan',
  merge: 'plan',
  describe: 'plan',
  description_wrong: 'plan',
  description_note: 'plan',
  permission: 'plan',
  plan: 'plan',
  reply: 'plan',
  validate: 'validate',
  validation_plan: 'validate',
  unwatched: 'watch',
  watch: 'watch',
  watch_reading: 'watch',
  close_out: 'close',
  shortfall: 'close',
  /* About the goal itself, or about the fleet carrying it: neither has a stage
     to be drawn in, so neither carries a dot. */
  config: null,
  config_gap: null,
  dispatch: null,
  intake: null,
  order: null,
  questions: 'discussion',
  findings: 'plan',
  limit: null,
  placement: null,
  profile: null,
  project_pull: null,
  fleet_stall: null,
  recovery: null,
  supply: null,
  upgrade: null,
};

/**
 * The asks a pane is about, which is what puts the dot on its nav entry. An ask whose pane
 * this deployment does not draw folds onto `close` exactly as its cards do — a dot nowhere
 * would be an ask the row never announces.
 */
function goalPaneAsks(page: GoalPageView, tab: GoalTab): NeedRow[] {
  const drawn = goalPanes(page);
  return page.needs.filter((row) => {
    const of = GOAL_ASK_TAB[row.kind];
    if (of === null) return false;
    return (drawn.includes(of) ? of : 'close') === tab;
  });
}

interface GoalNavEntry {
  tab: GoalTab;
  label: string;
  reading: string;
  tone: GoalStageTone;
  done: number | null;
  /** An ask is waiting in this pane, which is what the dot on the entry says. */
  needsYou: boolean;
  /**
   * The environments that carry this obligation, in promotion order — what the tab is
   * qualified by. Empty on `ask` and `plan`, which are nobody's obligation, and on an
   * obligation no environment opens: `validate` and `close` stand unqualified there, which
   * is the deployment saying the checks and the close-out are a person's.
   */
  on: string[];
}

/**
 * The page's one navigation control. It was two — a track strip reading the
 * stages and a tab row badging the same numbers one line below it — and two
 * controls stating one thing is why the page read as cluttered. A stage is
 * where you go, so the stage is the button.
 *
 * Every entry is always drawn, including an environment stage for a goal with
 * no environments: a control that changes shape between goals cannot be aimed
 * at from memory. → docs/spec/cockpit.md#the-panes
 */
export function buildGoalNav(page: GoalPageView): GoalNavEntry[] {
  const stages: Record<GoalTab, GoalStage> = {
    ask: askStage(page),
    discussion: { reading: 'notes and questions', tone: 'grey', done: null },
    plan: planStage(page),
    validate: validationStage(page),
    close: closeStage(page),
    watch: watchStage(page),
    supervisor: supervisorStage(page.supervisor),
  };
  return goalPanes(page).map((tab) => {
    const needsYou = goalPaneAsks(page, tab).length > 0 || (tab === 'ask' && parentAsked(page));
    const on = isObligation(tab) ? page.obligations[tab] : [];
    return { tab, label: GOAL_TAB_LABEL[tab], ...stages[tab], needsYou, on };
  });
}

export function goalTabTitle(
  entry: Pick<GoalNavEntry, 'tab' | 'label' | 'reading'>,
  selected: GoalTab,
  chosen: GoalTab | null,
  opening: GoalTabOpening,
): string {
  return entry.tab === selected && chosen === null
    ? `Opened here because ${opening.why}`
    : `${entry.label}: ${entry.reading} — go to it`;
}

/** → docs/spec/cockpit.md#a-goal-with-no-parent-feature */
function parentAsked(page: GoalPageView): boolean {
  return page.issue.state === 'open' && orphanOf(page.placesWorkItems, page.issue)?.settledAt === null;
}

function settled(page: GoalPageView): boolean {
  const { issue } = page;
  if (issue.state !== 'open' || issue.run?.dismissed === true) return true;
  if (issue.conclusion.verdict !== 'done') return false;
  return issue.conclusion.by === 'operator' || !checksOwed(page);
}

function checksOwed(page: GoalPageView): boolean {
  const v = page.issue.validation;
  return v !== null && v.unrun + v.failed + v.deferred + v.captured > 0;
}

function validationBegun(page: GoalPageView): boolean {
  return (
    page.checks.some((c) => c.supersededReason === null && c.state !== 'unrun') ||
    page.issue.localValidation !== null ||
    page.remoteSheets.length > 0
  );
}
