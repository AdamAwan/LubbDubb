import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, UnauthorizedError } from '../api.js';
import { connectWs } from '../apiSocket.js';
import type { WsClient } from '../api.js';
import type { AppState, GoalAgentsPayload, SetupPayload, StateSection } from '../types.js';
import { useNow } from '../hooks.js';
import { buildStateView, withLiveness, type CockpitView, type StateView } from '../view/viewModel.js';
import { useNavigation } from './useNavigation.js';
import type { Place } from './place.js';
import { logUsage, notePlace, placeReach } from './usage.js';
import type { CockpitActions } from './actions.js';
import { useCockpitActions } from './useCockpitActions.js';
import { fireNotifications, loadNotifyPrefs, notifiableChanges, notifySnapshot } from './notify.js';
import { reconnectWatch } from './reconnect.js';
import { reloadIfRebuilt } from './buildCheck.js';
import { goalPrNumbers } from '../view/goalRefs.js';
import { liveFeed } from './liveFeed.js';
import { supervisorFeed } from './supervisorFeed.js';
import { RefreshOrder } from './refreshOrder.js';

// → docs/spec/cockpit.md#the-address-bar

const REFRESH_COALESCE_MS = 200;
/** → docs/spec/cockpit.md#the-clock */
const VIEW_CLOCK_MS = 10_000;

type CockpitStatus =
  | { kind: 'loading' }
  | { kind: 'denied'; error: UnauthorizedError }
  | { kind: 'ready'; view: CockpitView; actions: CockpitActions };

function useSurfaceReach(place: Place, arrival: 'linked' | 'direct'): void {
  const reach = placeReach(place);
  const key = `${reach.key}:${arrival}`;
  useEffect(() => {
    notePlace(reach.key, arrival);
    if (reach.view !== null) logUsage(reach.view);
    // `key` is the whole dependency on purpose; `reach` is recomputed each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

type SocketEvent = {
  type: string;
  agentId?: string;
  delta?: string;
  text?: string;
  sections?: StateSection[];
  cap?: number;
  paused?: boolean;
};

function useStateFetch() {
  const [state, setState] = useState<AppState | null>(null);
  const [denied, setDenied] = useState<UnauthorizedError | null>(null);
  const order = useRef(new RefreshOrder());
  const refetchingWhole = useRef(false);

  const refresh = useCallback(async function load(sections: ReadonlySet<StateSection> | null): Promise<void> {
    const seq = order.current.begin();
    try {
      const patch = await api.getState(sections);
      const verdict = order.current.accept(seq, sections);
      if (verdict === 'refetch-whole') {
        if (refetchingWhole.current) return;
        refetchingWhole.current = true;
        try {
          await load(null);
        } finally {
          refetchingWhole.current = false;
        }
        return;
      }
      if (verdict === 'drop') return;
      if (patch.supervisor !== undefined) supervisorFeed.absorb(patch.supervisor.feed);
      setState((prev) => {
        if (prev === null || sections === null) return patch as AppState;
        return { ...prev, ...patch, refUrls: { ...prev.refUrls, ...patch.refUrls } };
      });
      setDenied(null);
    } catch (err) {
      if (err instanceof UnauthorizedError) setDenied(err);
    }
  }, []);

  return { state, setState, denied, refresh };
}

function useCoalescedRefresh(refresh: (sections: ReadonlySet<StateSection> | null) => Promise<void>) {
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshing = useRef(false);
  const refreshQueued = useRef(false);
  const pending = useRef<Set<StateSection> | null>(null);
  const waiting = useRef<(() => void)[]>([]);

  const arm = useCallback(
    function arm(): void {
      if (refreshing.current) {
        refreshQueued.current = true;
        return;
      }
      if (refreshTimer.current) return;
      refreshTimer.current = setTimeout(() => {
        refreshTimer.current = null;
        refreshing.current = true;
        const asked = pending.current;
        pending.current = new Set();
        const covered = waiting.current;
        waiting.current = [];
        void refresh(asked).finally(() => {
          refreshing.current = false;
          for (const settle of covered) settle();
          if (refreshQueued.current) {
            refreshQueued.current = false;
            arm();
          }
        });
      }, REFRESH_COALESCE_MS);
    },
    [refresh],
  );

  const scheduleRefresh = useCallback(
    (sections?: readonly StateSection[]): Promise<void> => {
      if (sections === undefined) pending.current = null;
      else if (pending.current !== null) for (const section of sections) pending.current.add(section);
      const landed = new Promise<void>((resolve) => waiting.current.push(resolve));
      arm();
      return landed;
    },
    [arm],
  );

  const cancelRefresh = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    const abandoned = waiting.current;
    waiting.current = [];
    for (const settle of abandoned) settle();
  }, []);

  return { scheduleRefresh, cancelRefresh };
}

function useLiveState() {
  const { state, setState, denied, refresh } = useStateFetch();
  const { scheduleRefresh, cancelRefresh } = useCoalescedRefresh(refresh);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WsClient | null>(null);
  const [lastPulseAt, setLastPulseAt] = useState<number>(() => Date.now());
  const rejoined = useRef(reconnectWatch());

  useEffect(() => {
    void refresh(null);
    const ws = connectWs(
      (ev) => {
        const e = ev as SocketEvent;
        if (e.type === 'control:changed' && typeof e.cap === 'number' && typeof e.paused === 'boolean') {
          const control = { cap: e.cap, paused: e.paused };
          setState((prev) => (prev === null ? prev : { ...prev, control }));
        } else if (e.type === 'dirty') void scheduleRefresh(e.sections);
        else if (e.type === 'world:changed' || e.type === 'world:events') void scheduleRefresh();
        else if (e.type === 'config:changed') window.dispatchEvent(new Event('lubbdubb:config-changed'));
        else if (e.type === 'cycle:end') {
          setLastPulseAt(Date.now());
          void scheduleRefresh();
        } else if (!supervisorFeed.apply(e)) liveFeed.apply(e);
      },
      (isConnected) => {
        setConnected(isConnected);
        if (!rejoined.current(isConnected)) return;
        void reloadIfRebuilt();
        void scheduleRefresh();
        window.dispatchEvent(new Event('lubbdubb:config-changed'));
      },
    );
    wsRef.current = ws;
    return () => {
      ws.close();
      wsRef.current = null;
      cancelRefresh();
    };
  }, [refresh, scheduleRefresh, setState, cancelRefresh]);

  return { state, denied, connected, refresh, scheduleRefresh, lastPulseAt, wsRef };
}

function useNotifications(state: AppState | null): void {
  const notified = useRef<ReturnType<typeof notifySnapshot> | null>(null);

  useEffect(() => {
    if (!state) return;
    const next = notifySnapshot(state);
    fireNotifications(notifiableChanges(notified.current, next), loadNotifyPrefs());
    notified.current = next;
  }, [state]);
}

function useGoalAgents(state: AppState | null, goalRef: string | null): GoalAgentsPayload | null {
  const [goalAgents, setGoalAgents] = useState<GoalAgentsPayload | null>(null);
  const goalPrs = state !== null && goalRef !== null ? goalPrNumbers(state, goalRef).join(',') : '';
  useEffect(() => {
    if (goalRef === null) {
      setGoalAgents(null);
      return;
    }
    let live = true;
    void api
      .getGoalAgents(goalRef, goalPrs === '' ? [] : goalPrs.split(',').map(Number))
      .then((payload) => {
        if (live) setGoalAgents(payload);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [goalRef, goalPrs]);
  return goalAgents;
}

function useAgentSubscription(wsRef: { readonly current: WsClient | null }, selected: string | null): void {
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws || !selected) return;
    ws.subscribe(selected);
    return () => ws.unsubscribe(selected);
  }, [wsRef, selected]);
}

function useSetup(): SetupPayload | null {
  const [setup, setSetup] = useState<SetupPayload | null>(null);
  const readSetup = useCallback(() => {
    void api
      .getSetup()
      .then(setSetup)
      .catch(() => setSetup(null));
  }, [setSetup]);
  useEffect(() => {
    readSetup();
    const onChanged = (): void => readSetup();
    window.addEventListener('lubbdubb:config-changed', onChanged);
    return () => window.removeEventListener('lubbdubb:config-changed', onChanged);
  }, [readSetup]);
  return setup;
}

export function useCockpit(): CockpitStatus {
  const { place, go, arrival } = useNavigation();
  useSurfaceReach(place, arrival);
  const live = useLiveState();
  const setup = useSetup();
  const now = useNow(VIEW_CLOCK_MS);
  useNotifications(live.state);
  const goalAgents = useGoalAgents(live.state, place.goal);
  useAgentSubscription(live.wsRef, place.agent);
  const { actions, appliedFixes } = useCockpitActions(live.refresh, live.scheduleRefresh, go);
  const base = useMemo(
    () => (live.state === null ? null : stateView(live.state, place, setup, appliedFixes, goalAgents)),
    [live.state, place, setup, appliedFixes, goalAgents],
  );
  const { connected, lastPulseAt } = live;
  const view = useMemo(
    () => (base === null ? null : withLiveness(base, { now, connected, lastPulseAt })),
    [base, now, connected, lastPulseAt],
  );

  if (live.denied) return { kind: 'denied', error: live.denied };
  if (view === null) return { kind: 'loading' };
  return { kind: 'ready', actions, view };
}

function stateView(
  state: AppState,
  place: Place,
  setup: SetupPayload | null,
  appliedFixes: ReturnType<typeof useCockpitActions>['appliedFixes'],
  goalAgents: GoalAgentsPayload | null,
): StateView {
  return buildStateView({
    state,
    setup,
    appliedFixes,
    selected: place.agent,
    viewingPlan: place.plan,
    regroupingPlan: place.planRegroup,
    viewingRetro: place.retro,
    hatching: place.hatch,
    viewingScratchpad: place.scratchpad,
    sheetEnvironment: place.sheetEnvironment,
    selectedGoal: place.goal,
    selectedPr: place.pr,
    goalAgents,
    consolePanel: place.panel,
    tab: place.tab,
    collapsed: place.collapsed,
    goalTab: place.goalTab,
    goalOpen: place.goalOpen,
    goalShut: place.goalShut,
    discussionKind: place.discussionKind,
    discussionState: place.discussionState,
    configTab: place.configTab,
    configGroup: place.configGroup,
    ticketWatch: place.ticketWatch,
    ticketTracking: place.ticketTracking,
    ticketState: place.ticketState,
    ticketFeature: place.ticketFeature,
    ticketGroup: place.ticketGroup,
    ticketOrder: place.ticketOrder,
    ticketView: place.ticketView,
    ticketColumns: place.ticketColumns,
    featureCard: place.featureCard,
    featureSort: place.featureSort,
    featureDensity: place.featureDensity,
    featureClosed: place.featureClosed,
    petsBlended: place.petsBlended,
    errorsBand: place.errorsBand,
    errorsSteady: place.errorsSteady,
    errorsSort: place.errorsSort,
    errorsShow: place.errorsShow,
    errorsText: place.errorsText,
    search: place.search,
    featureMode: place.featureMode,
    watchFilter: place.watchFilter,
    insightsScope: place.insightsScope,
    insightsQuestion: place.insightsQuestion,
    insightsKind: place.insightsKind,
    outcome: place.outcome,
    featurePrs: place.featurePrs,
    feedGoal: place.feedGoal,
    orchView: place.orchView,
    orchCycle: place.orchCycle,
    orchTrace: place.orchTrace,
    supervisorView: place.supervisorView,
    supervisorSession: place.supervisorSession,
    sourceView: place.sourceView,
    needsAsk: place.needsAsk,
    needsFolded: place.needsFolded,
    prsOpen: place.prsOpen,
    townIsland: place.townIsland,
    townOpen: place.townOpen,
    needsOpen: place.needsOpen,
    needsShut: place.needsShut,
  });
}
