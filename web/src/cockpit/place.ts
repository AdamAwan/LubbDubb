import type { ConfigTab, ConsolePanel, ConsoleTab } from './actions.js';
import { GOAL_SECTIONS, GOAL_TABS, type GoalTab } from '../view/goalPage.js';
import { overNeeds, readNeeds, writeNeeds } from './needsPlace.js';
import { ORCH_NOWHERE, readOrch, retiredOrchView, writeOrch, type OrchPlace } from './orchPlace.js';
import type {
  DiscussionEntryState,
  DiscussionKind,
  TicketOrder,
  TicketStateFacet,
  TicketStateFilter,
  TicketTrackingFilter,
  TicketWatchFilter,
} from '../types.js';

// → docs/spec/cockpit.md#the-address-bar

export interface Place extends OrchPlace {
  tab: ConsoleTab;
  goal: string | null;
  pr: number | null;
  panel: ConsolePanel;
  agent: string | null;
  plan: string | null;
  planRegroup: boolean;
  retro: string | null;
  hatch: string | null;
  scratchpad: string | null;
  /** Which pane of the goal page is open, or null to let the lifecycle rule pick. */
  goalTab: GoalTab | null;
  /**
   * Which part of the plan is in front, by slug, or null to let the page pick the
   * one that wants the operator. A pick made on **one** goal, so it is dropped on
   * the way to another, exactly as the pane and the folds are.
   */
  goalOpen: string[];
  goalShut: string[];
  /** Which kind of entry the Discussion tab draws, or null for every kind. → docs/spec/discussions.md#in-the-cockpit */
  discussionKind: DiscussionKind | null;
  /** Which state of entry the Discussion tab draws, or null for every state. */
  discussionState: DiscussionEntryState | null;
  configTab: ConfigTab;
  configGroup: string | null;
  /** Which environment's validation sheet is open on the goal page. → docs/spec/remote-validation.md */
  sheetEnvironment: string | null;
  collapsed: number[];
  ticketWatch: TicketWatchFilter;
  ticketTracking: TicketTrackingFilter;
  ticketState: TicketStateFilter;
  ticketFeature: number | 'none' | null;
  ticketGroup: 'feature' | 'flat';
  ticketOrder: TicketOrder;
  ticketView: 'table' | 'card';
  ticketColumns: string[];
  featureCard: number | null;
  featureSort: FeatureSort;
  featureDensity: FeatureDensity;
  /** Whether the feature board draws closed Features. */
  featureClosed: boolean;
  featurePrs: FeaturePrFilter;
  /** Whether the Pets page draws the pets that have been blended. */
  petsBlended: boolean;
  /** Which band the Errors tab draws, or null for the first. → docs/spec/app-errors.md#in-the-cockpit */
  errorsBand: string | null;
  /** Whether the Errors tab draws the steady and gone groups it folds away by default. */
  errorsSteady: boolean;
  /** Which column the Errors table is ordered by; `state` is the route's own moved-first order. */
  errorsSort: ErrorsSort;
  /** Which rows the Errors table keeps by what is missing on them. */
  errorsShow: ErrorsShow;
  /** The text the Errors table is narrowed to, or null for none. */
  errorsText: string | null;
  /** Whether Insights answers for this fleet or every fleet in the pool. → docs/spec/insights.md#across-the-pool */
  insightsScope: InsightsScope;
  /** Which of Insights' four questions is drilled into, or null for the landing. → docs/spec/insights.md#the-page */
  insightsQuestion: InsightsQuestion | null;
  /** Which kind of work's page Insights has open, or null. */
  insightsKind: InsightsKind | null;
  /** Whether the feature board is read as a board or worked one Feature at a time. */
  featureMode: FeatureMode;
  /** Which goals the Watch tab draws. */
  watchFilter: WatchFilter;
  /** Which outcome the Outcomes tab draws, by its vault id, or null for the first. → docs/spec/outcomes.md#in-the-cockpit */
  outcome: string | null;
  /** The ask Needs you has in front, by id, or null for the queue's first. → docs/spec/needs-you.md#the-ask-in-front */
  needsAsk: string | null;
  /** Whether the operator folded the ask in front. */
  needsFolded: boolean;
  /** What the operator opened, and folded, on Needs you's line: goals' parts by goal ref, modules and features by fold key. */
  needsOpen: string[];
  needsShut: string[];
  /** The pull request the PRs tab has open in its modal, or null. → docs/spec/pull-requests.md#the-pull-request-modal */
  prsOpen: number | null;
  /** The text in the search box, '' where it is open and empty, or null where it is shut. → docs/spec/search.md#the-box */
  search: string | null;
}

/**
 * How the feature board is read. `board` is every Feature at once, which answers
 * "how is the work going". `focus` is one Feature with its asks in front, which
 * answers "what do I do about it".
 */
export type FeatureMode = 'board' | 'focus';
export const FEATURE_MODES: readonly FeatureMode[] = ['board', 'focus'];

export type WatchFilter = 'all' | 'wants' | 'watching' | 'waiting';
const WATCH_FILTERS: readonly WatchFilter[] = ['all', 'wants', 'watching', 'waiting'];

/**
 * How much of each Feature the board draws. `brief` is the full card — the headline,
 * the lede, the three fields, the bar and the reach. `rows` is one line each: the
 * name and the headline, which is the whole of what a reader scanning for a Feature
 * needs, with the card they open still drawn in full.
 *
 * `auto` is the absent value and picks by size, because the right answer is a
 * property of the board rather than a preference: full cards are right for five
 * Features and unreadable for thirty, and an operator should not have to discover a
 * setting to be shown a page they can read.
 * → docs/spec/cockpit.md#the-board-at-length
 */
export type FeatureDensity = 'auto' | 'brief' | 'rows';
/** Not exported, on `FEATURE_PRS`' terms: nothing iterates it — the control names the
 *  two an operator can ask for, and `auto` is the absent third. */
const FEATURE_DENSITIES: readonly FeatureDensity[] = ['auto', 'brief', 'rows'];

export type ErrorsSort = 'state' | 'count' | 'last' | 'first';
const ERRORS_SORTS: readonly ErrorsSort[] = ['state', 'count', 'last', 'first'];
/** `ticketless` is no open ticket under the key; `goalless` is a link that names no goal, or none. */
export type ErrorsShow = 'all' | 'ticketless' | 'goalless';
export const ERRORS_SHOWS: readonly ErrorsShow[] = ['all', 'ticketless', 'goalless'];

export type InsightsScope = 'fleet' | 'pool';
const INSIGHTS_SCOPES: readonly InsightsScope[] = ['fleet', 'pool'];
export type InsightsQuestion = 'right_work' | 'done_right' | 'time' | 'capacity';
export const INSIGHTS_QUESTIONS: readonly InsightsQuestion[] = ['right_work', 'done_right', 'time', 'capacity'];
export type InsightsKind = 'feature' | 'bug' | 'tech_debt';
const INSIGHTS_KINDS: readonly InsightsKind[] = ['feature', 'bug', 'tech_debt'];

export type FeatureSort = 'wants-you' | 'moved' | 'done' | 'spend';
export const FEATURE_SORTS: readonly FeatureSort[] = ['wants-you', 'moved', 'done', 'spend'];
export type FeaturePrFilter = 'open' | 'done' | 'all';
const FEATURE_PRS: readonly FeaturePrFilter[] = ['open', 'done', 'all'];

const TABS: readonly ConsoleTab[] = [
  'home',
  'needs',
  'prs',
  'tickets',
  'features',
  'bots',
  'handled',
  'inbox',
  'errors',
  'insights',
  'outcomes',
  'watch',
  'local',
  'pets',
  'config',
  'feed',
];

const HOME_TABS: readonly ConsoleTab[] = ['home', 'needs', 'prs', 'tickets', 'features'];

const DEFAULT_HOME: ConsoleTab = 'needs';

export function homeTab(tab: ConsoleTab): ConsoleTab {
  return HOME_TABS.includes(tab) ? tab : DEFAULT_HOME;
}

/**
 * The patch that opens a goal page, or closes one.
 *
 * The pane and the section folds are picks made on **one** goal and are dropped on
 * the way to another. Carried over, the pane outranks the lifecycle rule on a goal
 * the operator has never opened — so a rail row sending them to a goal to answer
 * something lands them wherever they happened to be reading last, on a pane that
 * may draw nothing about why they were sent, with nothing red.
 * → docs/spec/cockpit.md#which-pane-opens
 *
 * @public the seam `useCockpit`'s goal moves are asserted through
 */
/** One drawer at a time: opening one shuts the others. → docs/spec/cockpit.md#how-a-surface-opens */
export function openDrawer(which: Partial<Pick<Place, 'agent' | 'retro' | 'scratchpad'>>): Partial<Place> {
  return { agent: null, retro: null, scratchpad: null, ...which };
}

/**
 * A console panel and the plan are pages drawn over the place they were opened
 * from, so moving to another page leaves them. An ask is a modal, not a page: it
 * leaves nothing. → docs/spec/cockpit.md#how-a-surface-opens
 */
export function leavesPanel(patch: Partial<Place>): Partial<Place> {
  const moves =
    'tab' in patch ||
    'goal' in patch ||
    'pr' in patch ||
    'featureCard' in patch ||
    typeof patch.panel === 'string' ||
    typeof patch.plan === 'string';
  return moves ? { panel: null, plan: null, planRegroup: false, ...patch } : patch;
}

const SEARCH_LEAVERS = ['tab', 'goal', 'pr', 'plan', 'panel', 'agent', 'retro', 'scratchpad'] as const;

/** Going anywhere from the search box shuts it, and the drawer it was opened over. → docs/spec/search.md#the-box */
export function leavesSearch(from: Place, patch: Partial<Place>): Partial<Place> {
  if (from.search === null || !SEARCH_LEAVERS.some((key) => key in patch)) return patch;
  return { ...openDrawer({}), search: null, ...patch };
}

/** Whether a move only retypes an open search, which is one step back rather than one per word. */
export function retypesSearch(from: Place, to: Place): boolean {
  return from.search !== null && to.search !== null && placeQuery({ ...from, search: to.search }) === placeQuery(to);
}

export function goalMove(current: Place, ref: string | null): Partial<Place> {
  if (ref === null) return { goal: null, pr: null };
  const move = { ...overNeeds(current.tab), goal: ref, pr: null, tab: homeTab(current.tab) };
  return current.goal === ref ? move : { ...move, goalTab: null, goalOpen: [], goalShut: [], supervisorSession: null };
}
export const NOWHERE: Place = {
  tab: 'home',
  goal: null,
  pr: null,
  panel: null,
  agent: null,
  plan: null,
  planRegroup: false,
  retro: null,
  hatch: null,
  scratchpad: null,
  goalTab: null,
  goalOpen: [],
  goalShut: [],
  discussionKind: null,
  discussionState: null,
  configTab: 'values',
  configGroup: null,
  sheetEnvironment: null,
  collapsed: [],
  ticketWatch: 'any',
  ticketTracking: 'live',
  ticketState: 'any',
  ticketFeature: null,
  ticketGroup: 'feature',
  ticketOrder: 'added',
  ticketView: 'table',
  ticketColumns: [],
  featureCard: null,
  featureSort: 'wants-you',
  featureDensity: 'auto',
  featureClosed: false,
  featurePrs: 'open',
  petsBlended: false,
  featureMode: 'board',
  watchFilter: 'all',
  outcome: null,
  errorsBand: null,
  errorsSteady: false,
  errorsSort: 'state',
  errorsShow: 'all',
  errorsText: null,
  insightsScope: 'fleet',
  insightsQuestion: null,
  insightsKind: null,
  ...ORCH_NOWHERE,
  needsAsk: null,
  needsFolded: false,
  needsOpen: [],
  needsShut: [],
  prsOpen: null,
  search: null,
};

const CONFIG_TABS: readonly ConfigTab[] = ['values', 'raw', 'ci', 'prompts', 'mcp', 'notifications', 'theme'];
const TAB_ALIASES: Readonly<Record<string, ConsoleTab>> = {
  backlog: 'tickets',
  work: 'tickets',
  inflight: 'needs',
  overview: 'home',
  reviewers: 'needs',
};

const PANEL_ALIASES: Readonly<Record<string, ConsoleTab>> = {
  /* The vivarium panel is the Pets page now, so a saved `?panel=pets` link lands
     on the surface that absorbed it rather than on the overview. */
  pets: 'pets',
  signals: 'feed',
  upnext: 'feed',
};
const SECTIONS: readonly string[] = GOAL_SECTIONS;
export const DISCUSSION_KINDS: readonly DiscussionKind[] = ['note', 'idea', 'question', 'decision'];
export const DISCUSSION_STATES: readonly DiscussionEntryState[] = ['open', 'answered', 'accepted', 'parked', 'dropped'];
const TICKET_WATCH: readonly TicketWatchFilter[] = ['any', 'watched', 'unwatched'];
const TICKET_TRACKING: readonly TicketTrackingFilter[] = ['any', 'live', 'frozen'];
const TICKET_GROUP = ['feature', 'flat'] as const;
const TICKET_ORDER: readonly TicketOrder[] = ['added', 'changed', 'cost'];
const TICKET_VIEW: readonly Place['ticketView'][] = ['table', 'card'];
const PANEL_NAMES: Record<Exclude<ConsolePanel, null | { ask: string }>, true> = {
  faults: true,
  launch: true,
  build: true,
  environments: true,
  localRun: true,
  tenants: true,
  setup: true,
  record: true,
  roadmap: true,
};

const PANELS = Object.keys(PANEL_NAMES) as Exclude<ConsolePanel, null | { ask: string }>[];

function param(query: URLSearchParams, key: string): string | null {
  const value = query.get(key);
  return value === null || value === '' ? null : value;
}

function readWhere(
  query: URLSearchParams,
): Pick<Place, 'tab' | 'goal' | 'pr' | 'panel' | 'agent' | 'plan' | 'planRegroup' | 'retro' | 'hatch' | 'scratchpad'> {
  const tab = param(query, 'tab');
  const panel = param(query, 'panel');
  const ask = param(query, 'ask');
  const goal = param(query, 'goal');
  const pr = readPrNumber(param(query, 'pr'));
  const named: ConsoleTab = query.has('settings')
    ? 'config'
    : (TABS.find((t) => t === tab) ??
      (tab !== null ? TAB_ALIASES[tab] : undefined) ??
      (panel !== null ? PANEL_ALIASES[panel] : undefined) ??
      'home');
  return {
    tab: goal !== null || pr !== null ? homeTab(named) : named,
    goal,
    pr,
    panel: ask !== null ? { ask } : (PANELS.find((p) => p === panel) ?? null),
    agent: param(query, 'agent'),
    plan: param(query, 'plan'),
    planRegroup: query.has('regroup'),
    retro: param(query, 'retro'),
    hatch: param(query, 'hatch'),
    scratchpad: param(query, 'pad'),
  };
}

function readPagePicks(
  query: URLSearchParams,
): Pick<
  Place,
  'goalTab' | 'goalOpen' | 'goalShut' | 'discussionKind' | 'discussionState' | 'configTab' | 'configGroup'
> {
  return {
    goalTab: GOAL_TABS.find((t) => t === param(query, 'pane')) ?? null,
    goalOpen: readStrings(param(query, 'open')).filter((name) => SECTIONS.includes(name)),
    goalShut: readStrings(param(query, 'shut')).filter((name) => SECTIONS.includes(name)),
    discussionKind: DISCUSSION_KINDS.find((k) => k === param(query, 'dkind')) ?? null,
    discussionState: DISCUSSION_STATES.find((s) => s === param(query, 'dstate')) ?? null,
    configTab: CONFIG_TABS.find((t) => t === param(query, 'section')) ?? 'values',
    configGroup: param(query, 'keys'),
  };
}

function readSheetAndFolds(query: URLSearchParams): Pick<Place, 'sheetEnvironment' | 'collapsed'> {
  return {
    sheetEnvironment: param(query, 'sheet'),
    collapsed: readNumbers(param(query, 'collapsed')),
  };
}

function readTicketFilters(
  query: URLSearchParams,
): Pick<
  Place,
  | 'ticketWatch'
  | 'ticketTracking'
  | 'ticketState'
  | 'ticketFeature'
  | 'ticketGroup'
  | 'ticketOrder'
  | 'ticketView'
  | 'ticketColumns'
> {
  return {
    ticketWatch: TICKET_WATCH.find((w) => w === param(query, 'watch')) ?? 'any',
    ...readTracking(param(query, 'tracking'), param(query, 'state')),
    ticketFeature: readFeature(param(query, 'feature')),
    ticketGroup: TICKET_GROUP.find((g) => g === param(query, 'group')) ?? 'feature',
    ticketOrder: TICKET_ORDER.find((o) => o === param(query, 'order')) ?? 'added',
    ticketView: TICKET_VIEW.find((v) => v === (param(query, 'layout') ?? param(query, 'view'))) ?? 'table',
    ticketColumns: readStrings(param(query, 'hide')),
  };
}

function readFeatureBoard(
  query: URLSearchParams,
): Pick<
  Place,
  | 'featureCard'
  | 'featureSort'
  | 'featureDensity'
  | 'featureClosed'
  | 'featurePrs'
  | 'petsBlended'
  | 'featureMode'
  | 'watchFilter'
  | 'outcome'
> {
  return {
    featureCard: readPrNumber(param(query, 'card')),
    featureSort: FEATURE_SORTS.find((s) => s === param(query, 'sort')) ?? 'wants-you',
    featureDensity: FEATURE_DENSITIES.find((d) => d === param(query, 'density')) ?? 'auto',
    featureClosed: query.has('closed'),
    featurePrs: FEATURE_PRS.find((f) => f === param(query, 'prs')) ?? 'open',
    petsBlended: query.has('blended'),
    featureMode: FEATURE_MODES.find((m) => m === param(query, 'fmode')) ?? 'board',
    watchFilter: WATCH_FILTERS.find((w) => w === param(query, 'wfilter')) ?? 'all',
    outcome: param(query, 'outcome'),
  };
}

function readErrors(
  query: URLSearchParams,
): Pick<Place, 'errorsBand' | 'errorsSteady' | 'errorsSort' | 'errorsShow' | 'errorsText'> {
  return {
    errorsBand: param(query, 'band'),
    errorsSteady: query.has('steady'),
    errorsSort: ERRORS_SORTS.find((s) => s === param(query, 'esort')) ?? 'state',
    errorsShow: ERRORS_SHOWS.find((s) => s === param(query, 'eshow')) ?? 'all',
    errorsText: param(query, 'etext')?.trim() || null,
  };
}

export function readPlace(search: string): Place {
  const query = new URLSearchParams(search);
  return {
    ...readWhere(query),
    ...readPagePicks(query),
    ...readSheetAndFolds(query),
    ...readTicketFilters(query),
    ...readFeatureBoard(query),
    ...readErrors(query),
    ...readInsights(query),
    ...readOrch(query),
    ...readNeeds(query),
    prsOpen: readPrNumber(query.get('popen')),
    search: query.get('find'),
    ...retiredOrchView(query),
  };
}

function readInsights(query: URLSearchParams): Pick<Place, 'insightsScope' | 'insightsQuestion' | 'insightsKind'> {
  return {
    insightsScope: INSIGHTS_SCOPES.find((s) => s === param(query, 'scope')) ?? 'fleet',
    insightsQuestion: INSIGHTS_QUESTIONS.find((q) => q === param(query, 'q')) ?? null,
    insightsKind: INSIGHTS_KINDS.find((k) => k === param(query, 'kind')) ?? null,
  };
}

function writeInsights(query: URLSearchParams, place: Place): void {
  if (place.insightsScope !== 'fleet') query.set('scope', place.insightsScope);
  if (place.insightsQuestion !== null) query.set('q', place.insightsQuestion);
  if (place.insightsKind !== null) query.set('kind', place.insightsKind);
}

function readTracking(
  tracking: string | null,
  state: string | null,
): { ticketTracking: TicketTrackingFilter; ticketState: TicketStateFilter } {
  if (state === 'open') return { ticketTracking: 'live', ticketState: 'any' };
  if (state === 'closed') return { ticketTracking: 'frozen', ticketState: 'any' };
  return {
    ticketTracking: TICKET_TRACKING.find((t) => t === tracking) ?? 'live',
    ticketState: state ?? 'any',
  };
}

export function statePick(
  facet: TicketStateFacet | null,
  tracking: TicketTrackingFilter,
): { state: TicketStateFilter; tracking?: TicketTrackingFilter } {
  if (facet === null) return { state: 'any' };
  if (facet.live === 0 && tracking === 'live') return { state: facet.state, tracking: 'any' };
  return { state: facet.state };
}

export const LIVE_WORK: { tracking: TicketTrackingFilter; state: TicketStateFilter } = {
  tracking: NOWHERE.ticketTracking,
  state: NOWHERE.ticketState,
};

export function widenedFor(
  state: TicketStateFilter,
  tracking: TicketTrackingFilter,
  states: readonly TicketStateFacet[],
): TicketStateFacet | null {
  if (tracking !== 'any' || state === 'any') return null;
  const facet = states.find((f) => f.state === state);
  return facet && facet.live === 0 ? facet : null;
}

function readPrNumber(value: string | null): number | null {
  const number = Number(value);
  return value !== null && Number.isInteger(number) && number > 0 ? number : null;
}

function readFeature(value: string | null): number | 'none' | null {
  if (value === null) return null;
  if (value === 'none') return 'none';
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

export function readStrings(value: string | null): string[] {
  if (value === null) return [];
  const seen = new Set<string>();
  for (const part of value.split(',')) {
    const state = part.trim();
    if (state !== '') seen.add(state);
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

function readNumbers(value: string | null): number[] {
  if (value === null) return [];
  const seen = new Set<number>();
  for (const part of value.split(',')) {
    const n = Number(part);
    if (Number.isInteger(n) && n > 0) seen.add(n);
  }
  return [...seen].sort((a, b) => a - b);
}

function writeWhere(query: URLSearchParams, place: Place): void {
  if (place.tab !== 'home') query.set('tab', place.tab);
  if (place.goal !== null) query.set('goal', place.goal);
  if (place.pr !== null) query.set('pr', String(place.pr));
  if (place.panel !== null) {
    if (typeof place.panel === 'object') query.set('ask', place.panel.ask);
    else query.set('panel', place.panel);
  }
  if (place.agent !== null) query.set('agent', place.agent);
  if (place.plan !== null) {
    query.set('plan', place.plan);
    if (place.planRegroup) query.set('regroup', '1');
  }
  if (place.retro !== null) query.set('retro', place.retro);
  if (place.hatch !== null) query.set('hatch', place.hatch);
  if (place.scratchpad !== null) query.set('pad', place.scratchpad);
}

function writePagePicks(query: URLSearchParams, place: Place): void {
  if (place.goalTab !== null) query.set('pane', place.goalTab);
  if (place.goalOpen.length > 0) query.set('open', place.goalOpen.join(','));
  if (place.goalShut.length > 0) query.set('shut', place.goalShut.join(','));
  if (place.discussionKind !== null) query.set('dkind', place.discussionKind);
  if (place.discussionState !== null) query.set('dstate', place.discussionState);
  if (place.configTab !== 'values') query.set('section', place.configTab);
  if (place.configGroup !== null) query.set('keys', place.configGroup);
}

function writeSheetAndFolds(query: URLSearchParams, place: Place): void {
  if (place.sheetEnvironment !== null) query.set('sheet', place.sheetEnvironment);
  if (place.collapsed.length > 0) {
    query.set('collapsed', [...place.collapsed].sort((a, b) => a - b).join(','));
  }
}

function writeTicketFilters(query: URLSearchParams, place: Place): void {
  if (place.ticketWatch !== 'any') query.set('watch', place.ticketWatch);
  if (place.ticketTracking !== 'live') query.set('tracking', place.ticketTracking);
  if (place.ticketState !== 'any') query.set('state', place.ticketState);
  if (place.ticketFeature !== null) query.set('feature', String(place.ticketFeature));
  if (place.ticketGroup !== 'feature') query.set('group', place.ticketGroup);
  if (place.ticketOrder !== 'added') query.set('order', place.ticketOrder);
  if (place.ticketView !== 'table') query.set('layout', place.ticketView);
  if (place.ticketColumns.length > 0) {
    query.set('hide', [...place.ticketColumns].sort((a, b) => a.localeCompare(b)).join(','));
  }
}

function writeFeatureBoard(query: URLSearchParams, place: Place): void {
  if (place.featureCard !== null) query.set('card', String(place.featureCard));
  if (place.featureSort !== 'wants-you') query.set('sort', place.featureSort);
  if (place.featureDensity !== 'auto') query.set('density', place.featureDensity);
  if (place.featureClosed) query.set('closed', '1');
  if (place.featurePrs !== 'open') query.set('prs', place.featurePrs);
  if (place.petsBlended) query.set('blended', '1');
  if (place.featureMode !== 'board') query.set('fmode', place.featureMode);
  if (place.watchFilter !== 'all') query.set('wfilter', place.watchFilter);
  if (place.outcome !== null) query.set('outcome', place.outcome);
}

function writeErrors(query: URLSearchParams, place: Place): void {
  if (place.errorsBand !== null) query.set('band', place.errorsBand);
  if (place.errorsSteady) query.set('steady', '1');
  if (place.errorsSort !== 'state') query.set('esort', place.errorsSort);
  if (place.errorsShow !== 'all') query.set('eshow', place.errorsShow);
  if (place.errorsText !== null) query.set('etext', place.errorsText);
}

export function placeQuery(place: Place): string {
  const query = new URLSearchParams();
  writeWhere(query, place);
  writePagePicks(query, place);
  writeSheetAndFolds(query, place);
  writeTicketFilters(query, place);
  writeFeatureBoard(query, place);
  writeInsights(query, place);
  writeErrors(query, place);
  writeOrch(query, place);
  writeNeeds(query, place);
  if (place.prsOpen !== null) query.set('popen', String(place.prsOpen));
  if (place.search !== null) query.set('find', place.search);
  const encoded = query.toString();
  return encoded === '' ? '' : `?${encoded}`;
}
