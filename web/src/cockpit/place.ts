import type { ConfigTab, ConsolePanel, ConsoleTab, InsightsScope, InsightsView } from './actions.js';
import { GOAL_SECTIONS, GOAL_TABS, type GoalTab } from '../view/goalPage.js';
import { overNeeds, readNeeds, writeNeeds } from './needsPlace.js';
import type {
  DiscussionEntryState,
  DiscussionKind,
  InsightsWindow,
  TicketOrder,
  TicketStateFacet,
  TicketStateFilter,
  TicketTrackingFilter,
  TicketWatchFilter,
} from '../types.js';

// → docs/spec/17-cockpit.md#the-address-bar

export interface Place {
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
  /** Which kind of entry the Discussion tab draws, or null for every kind. → 40-discussions.md#in-the-cockpit */
  discussionKind: DiscussionKind | null;
  /** Which state of entry the Discussion tab draws, or null for every state. */
  discussionState: DiscussionEntryState | null;
  configTab: ConfigTab;
  configGroup: string | null;
  insightsView: InsightsView;
  insightsScope: InsightsScope;
  insightsWindow: InsightsWindow;
  poolProject: string | null;
  /** Which dispatch rule the pool's Trend tab charts, or null for the busiest. */
  poolStep: string | null;
  /** Which environment's validation sheet is open on the goal page. → 36-remote-validation.md */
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
  /** The goal row the Work tab has open, as its goal ref (`none` for the ticketless row), or null. → 17-cockpit.md#the-work-tab */
  workRow: string | null;
  /** Whether the Work tab draws the goals not in flight, which it folds by default. */
  workLater: boolean;
  /** Which shape the overview draws in. */
  overview: OverviewShape;
  /** Which band the Errors tab draws, or null for the first. → 39-app-errors.md#in-the-cockpit */
  errorsBand: string | null;
  /** Whether the Errors tab draws the steady and gone groups it folds away by default. */
  errorsSteady: boolean;
  /** Which column the Errors table is ordered by; `state` is the route's own moved-first order. */
  errorsSort: ErrorsSort;
  /** Which rows the Errors table keeps by what is missing on them. */
  errorsShow: ErrorsShow;
  /** The text the Errors table is narrowed to, or null for none. */
  errorsText: string | null;
  /** Whether the feature board is read as a board or worked one Feature at a time. */
  featureMode: FeatureMode;
  /** The goal the Feed tab is narrowed to, as its issue number, or null for every goal. → docs/spec/06-feed.md#in-the-cockpit */
  feedGoal: number | null;
  /** The ask Needs you has in front, by id, or null for the queue's first. → docs/spec/11-needs-you.md#the-ask-in-front */
  needsAsk: string | null;
  /** Whether the operator folded the ask in front. */
  needsFolded: boolean;
  /** Goals whose parts the operator opened, and folded, on Needs you's line, by goal ref. */
  needsOpen: string[];
  needsShut: string[];
}

/**
 * The overview's shape. `cards` is what the deployment has always drawn — fleet,
 * goals, pull requests. `focus` leads with what the operator must answer rather
 * than what the harness is doing.
 */
export type OverviewShape = 'cards' | 'focus';
export const OVERVIEW_SHAPES: readonly OverviewShape[] = ['cards', 'focus'];

/* `overview=next` is what this shape was called, and a link naming it is one an
   operator saved or sent — so it lands on the shape rather than falling back to
   Cards, which is the wrong surface and says nothing about why. */
const OVERVIEW_WAS: Record<string, OverviewShape> = { next: 'focus' };

/**
 * How the feature board is read. `board` is every Feature at once, which answers
 * "how is the work going". `focus` is one Feature with its asks in front, which
 * answers "what do I do about it".
 */
export type FeatureMode = 'board' | 'focus';
export const FEATURE_MODES: readonly FeatureMode[] = ['board', 'focus'];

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
 * → docs/spec/17-cockpit.md#the-board-at-length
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

export type FeatureSort = 'wants-you' | 'moved' | 'done' | 'spend';
export const FEATURE_SORTS: readonly FeatureSort[] = ['wants-you', 'moved', 'done', 'spend'];
export type FeaturePrFilter = 'open' | 'done' | 'all';
const FEATURE_PRS: readonly FeaturePrFilter[] = ['open', 'done', 'all'];

const TABS: readonly ConsoleTab[] = [
  'overview',
  'needs',
  'prs',
  'inflight',
  'tickets',
  'features',
  'bots',
  'handled',
  'reviewers',
  'errors',
  'insights',
  'pets',
  'config',
  'feed',
];

const HOME_TABS: readonly ConsoleTab[] = ['overview', 'needs', 'prs', 'inflight', 'tickets', 'features'];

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
 * → docs/spec/17-cockpit.md#which-pane-opens
 *
 * @public the seam `useCockpit`'s goal moves are asserted through
 */
export function goalMove(current: Place, ref: string | null): Partial<Place> {
  if (ref === null) return { goal: null, pr: null };
  const move = { ...overNeeds(current.tab), goal: ref, pr: null, tab: homeTab(current.tab) };
  return current.goal === ref ? move : { ...move, goalTab: null, goalOpen: [], goalShut: [] };
}
const INSIGHTS_VIEWS: readonly InsightsView[] = [
  'economics',
  'allowance',
  'reliability',
  'throughput',
  'causes',
  'trend',
  'mcp',
  'usage',
];
const INSIGHTS_SCOPES: readonly InsightsScope[] = ['mine', 'pool'];
/* The tabs the pool can answer. The rest are readings only a fleet holds about
   itself. → docs/spec/17-cockpit.md#just-me-or-the-pool */
export const POOL_VIEWS: readonly InsightsView[] = ['economics', 'causes', 'throughput', 'trend', 'usage'];
const INSIGHTS_WINDOWS: readonly InsightsWindow[] = ['session', '6h', '24h', '7d', '30d', 'all'];
const DEFAULT_INSIGHTS_WINDOW: InsightsWindow = '7d';

export const NOWHERE: Place = {
  tab: 'needs',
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
  insightsView: 'economics',
  insightsScope: 'mine',
  poolProject: null,
  poolStep: null,
  sheetEnvironment: null,
  insightsWindow: DEFAULT_INSIGHTS_WINDOW,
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
  workRow: null,
  workLater: false,
  overview: 'cards',
  featureMode: 'board',
  errorsBand: null,
  errorsSteady: false,
  errorsSort: 'state',
  errorsShow: 'all',
  errorsText: null,
  feedGoal: null,
  needsAsk: null,
  needsFolded: false,
  needsOpen: [],
  needsShut: [],
};

const CONFIG_TABS: readonly ConfigTab[] = ['values', 'raw', 'ci', 'prompts', 'mcp', 'notifications', 'theme'];
const TAB_ALIASES: Readonly<Record<string, ConsoleTab>> = {
  backlog: 'tickets',
  work: 'tickets',
};

const PANEL_ALIASES: Readonly<Record<string, ConsoleTab>> = {
  /* The vivarium panel is the Pets page now, so a saved `?panel=pets` link lands
     on the surface that absorbed it rather than on the overview. */
  pets: 'pets',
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
  upnext: true,
  signals: true,
  environments: true,
  localRun: true,
  tenants: true,
  setup: true,
  record: true,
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
      'needs');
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

function readInsightsPage(
  query: URLSearchParams,
): Pick<
  Place,
  'insightsView' | 'insightsScope' | 'poolProject' | 'poolStep' | 'sheetEnvironment' | 'insightsWindow' | 'collapsed'
> {
  return {
    ...readInsights(param(query, 'view'), param(query, 'scope')),
    poolProject: param(query, 'project') ?? null,
    poolStep: param(query, 'step') ?? null,
    sheetEnvironment: param(query, 'sheet'),
    insightsWindow: INSIGHTS_WINDOWS.find((w) => w === param(query, 'win')) ?? DEFAULT_INSIGHTS_WINDOW,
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
  | 'workRow'
  | 'workLater'
  | 'overview'
  | 'featureMode'
> {
  return {
    featureCard: readPrNumber(param(query, 'card')),
    featureSort: FEATURE_SORTS.find((s) => s === param(query, 'sort')) ?? 'wants-you',
    featureDensity: FEATURE_DENSITIES.find((d) => d === param(query, 'density')) ?? 'auto',
    featureClosed: query.has('closed'),
    featurePrs: FEATURE_PRS.find((f) => f === param(query, 'prs')) ?? 'open',
    petsBlended: query.has('blended'),
    workRow: param(query, 'row'),
    workLater: query.has('later'),
    overview: readOverview(param(query, 'overview')),
    featureMode: FEATURE_MODES.find((m) => m === param(query, 'fmode')) ?? 'board',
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
    ...readInsightsPage(query),
    ...readTicketFilters(query),
    ...readFeatureBoard(query),
    ...readErrors(query),
    feedGoal: readPrNumber(param(query, 'fgoal')),
    ...readNeeds(query),
  };
}

/* `view=pool` was a tab of its own before the pool became a scope, so a saved
   link naming it lands on the scope with the tab the old one opened on. */
function readInsights(
  view: string | null,
  scope: string | null,
): { insightsView: InsightsView; insightsScope: InsightsScope } {
  if (view === 'pool') return { insightsView: 'economics', insightsScope: 'pool' };
  /* `mix` asked Economics' own question of the same payload, so its two tables are
     sections of that tab now and a link naming it lands there. */
  if (view === 'mix') return { insightsView: 'economics', insightsScope: 'mine' };
  const chosen = INSIGHTS_VIEWS.find((v) => v === view) ?? 'economics';
  const where = INSIGHTS_SCOPES.find((s) => s === scope) ?? 'mine';
  if (where === 'pool' && !POOL_VIEWS.includes(chosen)) return { insightsView: 'economics', insightsScope: 'pool' };
  return { insightsView: chosen, insightsScope: where };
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
  if (place.tab !== 'needs') query.set('tab', place.tab);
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

function writeInsightsPage(query: URLSearchParams, place: Place): void {
  if (place.insightsView !== 'economics') query.set('view', place.insightsView);
  if (place.insightsScope !== 'mine') query.set('scope', place.insightsScope);
  if (place.poolProject !== null) query.set('project', place.poolProject);
  if (place.poolStep !== null) query.set('step', place.poolStep);
  if (place.sheetEnvironment !== null) query.set('sheet', place.sheetEnvironment);
  if (place.insightsWindow !== DEFAULT_INSIGHTS_WINDOW) query.set('win', place.insightsWindow);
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
  if (place.workRow !== null) query.set('row', place.workRow);
  if (place.workLater) query.set('later', '1');
  if (place.overview !== 'cards') query.set('overview', place.overview);
  if (place.featureMode !== 'board') query.set('fmode', place.featureMode);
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
  writeInsightsPage(query, place);
  writeTicketFilters(query, place);
  writeFeatureBoard(query, place);
  writeErrors(query, place);
  if (place.feedGoal !== null) query.set('fgoal', String(place.feedGoal));
  writeNeeds(query, place);
  const encoded = query.toString();
  return encoded === '' ? '' : `?${encoded}`;
}

function readOverview(value: string | null): OverviewShape {
  if (value === null) return 'cards';
  return OVERVIEW_SHAPES.find((o) => o === value) ?? OVERVIEW_WAS[value] ?? 'cards';
}
