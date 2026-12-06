import type {
  CockpitDecision,
  OfferedMove,
  SupervisorFeedRow,
  SupervisorLine,
  SupervisorSection,
  SupervisorWake,
  TranscriptEntry,
} from '../types.js';

// → docs/spec/06-feed.md#the-orchestrator-tab

/** One cycle as the decision log shows it: what it did with each action it was handed. */
export interface CycleSummary {
  cycleId: string;
  at: string;
  executed: number;
  deferred: number;
  rejected: number;
  skipped: number;
  decisions: CockpitDecision[];
}

/** The decision log grouped into cycles, newest first; within a cycle, the order the executor wrote them. */
export function cycleSummaries(decisions: readonly CockpitDecision[]): CycleSummary[] {
  const byCycle = new Map<string, CycleSummary>();
  for (const d of decisions) {
    let cycle = byCycle.get(d.cycleId);
    if (cycle === undefined) {
      cycle = { cycleId: d.cycleId, at: d.createdAt, executed: 0, deferred: 0, rejected: 0, skipped: 0, decisions: [] };
      byCycle.set(d.cycleId, cycle);
    }
    cycle[d.outcome] += 1;
    cycle.decisions.push(d);
    if (d.createdAt > cycle.at) cycle.at = d.createdAt;
  }
  for (const cycle of byCycle.values()) cycle.decisions.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return [...byCycle.values()].sort((a, b) => b.at.localeCompare(a.at));
}

/** Moves offered to a supervisor that it has not picked, longest waiting first. */
export function waitingOffers(offered: readonly OfferedMove[]): OfferedMove[] {
  return [...offered].sort((a, b) => (a.since ?? '￿').localeCompare(b.since ?? '￿'));
}

export type WakeState = 'waking' | 'failing' | 'over-budget' | 'queued' | 'idle';
export type WakeQueueState = Exclude<WakeState, 'idle'>;

/** Most in need of a look first. */
const WAKE_ORDER: Record<WakeState, number> = { waking: 0, failing: 1, 'over-budget': 2, queued: 3, idle: 4 };

export interface WakeQueueRow {
  goal: number;
  state: WakeQueueState;
  events: number;
}

/**
 * The supervisors that are awake or have news: waking, failing, over their hourly budget, or with
 * events waiting for the next wake.
 */
export function wakeQueue(section: SupervisorSection): WakeQueueRow[] {
  return section.supervisors
    .flatMap((line): WakeQueueRow[] => {
      const state = wakeState(line, section.budget);
      return state === 'idle' ? [] : [{ goal: line.goal, state, events: line.queuedEvents }];
    })
    .sort((a, b) => WAKE_ORDER[a.state] - WAKE_ORDER[b.state] || a.goal - b.goal);
}

export function wakeState(line: SupervisorLine, budget: SupervisorSection['budget']): WakeState {
  if (line.status === 'waking') return 'waking';
  if (line.failedWakes > 0) return 'failing';
  if (line.queuedEvents === 0) return 'idle';
  const spent = line.wakesThisHour >= budget.wakesPerHour || budget.fleetWakesThisHour >= budget.fleetWakesPerHour;
  return spent ? 'over-budget' : 'queued';
}

/** The supervisors' refused rows within the window, newest first. */
export function refusedSince(feed: readonly SupervisorFeedRow[], since: number): SupervisorFeedRow[] {
  return feed.filter((r) => r.kind === 'refused' && new Date(r.at).getTime() >= since);
}

export interface SupervisorTally {
  waking: number;
  failing: number;
  total: number;
}

export function supervisorTally(section: SupervisorSection): SupervisorTally {
  const tally = { waking: 0, failing: 0, total: section.supervisors.length };
  for (const line of section.supervisors) {
    const state = wakeState(line, section.budget);
    if (state === 'waking' || state === 'failing') tally[state] += 1;
  }
  return tally;
}

/** Of a wake's input, the share read from the prompt cache, 0 to 1; null where it is not known. */
export function cacheShare(wake: Pick<SupervisorWake, 'inputTokens' | 'cacheReadTokens'>): number | null {
  if (wake.inputTokens === null || wake.cacheReadTokens === null || wake.inputTokens === 0) return null;
  return wake.cacheReadTokens / wake.inputTokens;
}

/** The hit rate over the wakes that know their cache use: cache reads over all input read. */
export function cacheHitRate(wakes: readonly SupervisorWake[]): number | null {
  let input = 0;
  let cached = 0;
  for (const w of wakes) {
    if (w.inputTokens === null || w.cacheReadTokens === null) continue;
    input += w.inputTokens;
    cached += w.cacheReadTokens;
  }
  return input === 0 ? null : cached / input;
}

/** One wake as the Supervisor tab draws it: its record, if one is shipped, and its feed rows oldest first. */
export interface WakeGroup {
  wakeId: string | null;
  wake: SupervisorWake | null;
  rows: SupervisorFeedRow[];
}

/** The goal's feed rows grouped by wake, newest wake first. Rows with no wake stand alone. */
export function wakeGroups(feed: readonly SupervisorFeedRow[], wakes: readonly SupervisorWake[]): WakeGroup[] {
  const byId = new Map(wakes.map((w) => [w.wakeId, w]));
  const groups: WakeGroup[] = [];
  const index = new Map<string, WakeGroup>();
  for (const row of feed) {
    if (row.wakeId === null) {
      groups.push({ wakeId: null, wake: null, rows: [row] });
      continue;
    }
    let group = index.get(row.wakeId);
    if (group === undefined) {
      group = { wakeId: row.wakeId, wake: byId.get(row.wakeId) ?? null, rows: [] };
      index.set(row.wakeId, group);
      groups.push(group);
    }
    group.rows.push(row);
  }
  for (const g of groups) g.rows.sort((a, b) => a.id - b.id);
  return groups;
}

/** One turn of a saved conversation: the wake message that started it and what followed. */
export interface TranscriptTurn {
  index: number;
  at: string | null;
  entries: TranscriptEntry[];
  /** Summed over the turn's model calls. */
  input: number;
  cacheRead: number;
  output: number;
  /** What the turn's last model call read: how full the context was when it ended. */
  context: number | null;
}

/** A session cut into turns at each wake message, oldest first. Entries before the first wake form a turn of their own. */
export function transcriptTurns(entries: readonly TranscriptEntry[]): TranscriptTurn[] {
  const turns: TranscriptTurn[] = [];
  let current: TranscriptTurn | null = null;
  for (const entry of entries) {
    if (current === null || entry.role === 'wake') {
      current = {
        index: turns.length + 1,
        at: entry.at,
        entries: [],
        input: 0,
        cacheRead: 0,
        output: 0,
        context: null,
      };
      turns.push(current);
    }
    current.entries.push(entry);
    if (entry.usage !== undefined) {
      current.input += entry.usage.input;
      current.cacheRead += entry.usage.cacheRead;
      current.output += entry.usage.output;
      current.context = entry.usage.input + entry.usage.output;
    }
  }
  return turns;
}

type SupervisorKind = 'fleet' | 'module' | 'feature' | 'goal';

/** One supervisor in the owner tree, its state the most pressing of its own and every one below it. */
export interface SupervisorNode {
  kind: SupervisorKind;
  line: SupervisorLine;
  state: WakeState;
  children: SupervisorNode[];
}

/** The supervisors as the team is: modules over their features over their goals, and those placed in none. */
export interface SupervisorTree {
  fleet: SupervisorNode | null;
  modules: SupervisorNode[];
  loose: SupervisorNode[];
}

function byState(nodes: SupervisorNode[]): SupervisorNode[] {
  return [...nodes].sort((a, b) => WAKE_ORDER[a.state] - WAKE_ORDER[b.state] || a.line.goal - b.line.goal);
}

function node(
  kind: SupervisorKind,
  line: SupervisorLine,
  budget: SupervisorSection['budget'],
  children: SupervisorNode[],
): SupervisorNode {
  const state = children.reduce(
    (worst, c) => (WAKE_ORDER[c.state] < WAKE_ORDER[worst] ? c.state : worst),
    wakeState(line, budget),
  );
  return { kind, line, state, children: byState(children) };
}

export function supervisorTree(section: SupervisorSection): SupervisorTree {
  const { budget } = section;
  const goals = new Map(section.supervisors.map((g) => [g.goal, g]));
  const placedGoals = new Set<number>();
  const features = new Map(
    section.features.map((f) => {
      const children = f.goals.flatMap((g) => {
        const line = goals.get(g);
        if (line === undefined) return [];
        placedGoals.add(g);
        return [node('goal', line, budget, [])];
      });
      return [f.goal, node('feature', f, budget, children)] as const;
    }),
  );
  const placedFeatures = new Set<number>();
  const modules = section.modules.map((m) => {
    const children = m.features.flatMap((f) => {
      const feature = features.get(f);
      if (feature === undefined) return [];
      placedFeatures.add(f);
      return [feature];
    });
    return node('module', m, budget, children);
  });
  const loose = [
    ...[...features.entries()].filter(([key]) => !placedFeatures.has(key)).map(([, f]) => f),
    ...section.supervisors.filter((g) => !placedGoals.has(g.goal)).map((g) => node('goal', g, budget, [])),
  ];
  return {
    fleet: section.fleet === null ? null : node('fleet', section.fleet, budget, []),
    modules: byState(modules),
    loose: byState(loose),
  };
}
