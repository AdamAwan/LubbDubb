import type {
  FeatureChildRow,
  FeatureProgress,
  FeatureProgressStory,
  OutcomeNode,
  OutcomesPage,
  SignalsPage,
  WatchFeatureRead,
  WatchPayload,
} from '../types.js';

// → docs/spec/cockpit.md#the-feature-page

type StationState = 'done' | 'here' | 'stuck' | 'ahead';

export interface RouteStation {
  number: number;
  title: string;
  wave: number;
  state: StationState;
  /** The first change users see lands with this story. */
  usersSee: boolean;
  /** The numbers of the asks on you about this story, as the Needs-you list numbers them. */
  asks: number[];
}

const FINISHED = new Set(['merged', 'concluded', 'retired']);

function fromParts(story: FeatureProgressStory): StationState | null {
  const live = story.parts.filter((p) => p.state !== 'retired');
  if (live.length === 0) return null;
  if (live.every((p) => FINISHED.has(p.state))) return 'done';
  if (live.some((p) => p.state === 'working')) return 'here';
  if (live.some((p) => p.state === 'blocked')) return 'stuck';
  if (live.some((p) => FINISHED.has(p.state))) return 'here';
  return 'ahead';
}

function fromStanding(child: FeatureChildRow | undefined): StationState {
  switch (child?.standing) {
    case 'delivered':
    case 'settled':
      return 'done';
    case 'inFlight':
      return 'here';
    case 'fellShort':
      return 'stuck';
    default:
      return 'ahead';
  }
}

/**
 * The Feature's stories as stops on one line, in the order they are worked: wave, then the
 * order's own order. A story's stop says whether it is done, being worked, stuck or still
 * ahead, read from its plan's parts where it has any and from its standing where it has none.
 * Without the progress read the stops are the board's children, all in one wave.
 */
export function featureRoute(
  progress: FeatureProgress | null,
  children: readonly FeatureChildRow[],
  askGoals: readonly (number | null)[],
): RouteStation[] {
  const asks = (number: number): number[] => askGoals.flatMap((goal, i) => (goal === number ? [i + 1] : []));
  const child = (number: number): FeatureChildRow | undefined => children.find((c) => c.number === number);
  if (progress === null) {
    return children.map((c) => ({
      number: c.number,
      title: c.title,
      wave: 0,
      state: fromStanding(c),
      usersSee: false,
      asks: asks(c.number),
    }));
  }
  return [...progress.stories]
    .map((story, at) => ({ story, at }))
    .sort((a, b) => a.story.wave - b.story.wave || a.at - b.at)
    .map(({ story }) => ({
      number: story.number,
      title: story.title,
      wave: story.wave,
      state: fromParts(story) ?? fromStanding(child(story.number)),
      usersSee: progress.firstVisible?.story === story.number,
      asks: asks(story.number),
    }));
}

export interface RouteWave {
  wave: number;
  state: StationState;
  done: number;
  stations: RouteStation[];
}

function waveState(stations: readonly RouteStation[]): StationState {
  if (stations.every((s) => s.state === 'done')) return 'done';
  if (stations.some((s) => s.state === 'stuck')) return 'stuck';
  if (stations.some((s) => s.state !== 'ahead')) return 'here';
  return 'ahead';
}

/**
 * The route's stops gathered into waves, in order: the stories of one wave are worked side by side,
 * so the wave is the stop on the line and its stories hang off it. A wave is done when every story
 * in it is, stuck when any is, being worked once any has started, and otherwise not started.
 */
export function featureWaves(stations: readonly RouteStation[]): RouteWave[] {
  const waves: RouteWave[] = [];
  for (const s of stations) {
    const last = waves.at(-1);
    if (last?.wave === s.wave) last.stations.push(s);
    else waves.push({ wave: s.wave, state: 'ahead', done: 0, stations: [s] });
  }
  return waves.map((w) => ({
    ...w,
    state: waveState(w.stations),
    done: w.stations.filter((s) => s.state === 'done').length,
  }));
}

/** A standing read of the Feature, or one a story handed up, with its newest readings oldest first. */
interface FeatureWatchRow {
  read: WatchFeatureRead;
  latest: WatchFeatureRead['readings'][number] | null;
  trail: WatchFeatureRead['readings'];
}

/** A story under the Feature that is on its watch window, or has been judged. */
interface FeatureWatchGoal {
  goal: number;
  watching: boolean;
  verdict: 'proven' | 'not_proven' | 'regressed' | null;
}

export interface FeatureWatch {
  reads: FeatureWatchRow[];
  goals: FeatureWatchGoal[];
}

const TRAIL = 12;

export function featureWatch(watch: WatchPayload, feature: number): FeatureWatch {
  const reads = (watch.features.find((f) => f.feature === feature)?.reads ?? []).map((read) => {
    const ordered = [...read.readings].sort((a, b) => a.at.localeCompare(b.at));
    return { read, latest: ordered.at(-1) ?? null, trail: ordered.slice(-TRAIL) };
  });
  const goals = watch.goals
    .filter((g) => g.feature === feature && (g.watchStartedAt !== null || g.verdict !== null))
    .map((g) => ({ goal: g.goal, watching: g.verdict === null, verdict: g.verdict?.outcome ?? null }));
  return { reads, goals };
}

export interface FeatureSignalRow {
  name: string;
  summary: string;
  stale: boolean;
  fetchedAt: string;
}

/** What each stored signal says about this Feature: only the entries it wrote for it, never its fleet-wide headline. */
export function featureSignals(page: SignalsPage, feature: number): FeatureSignalRow[] {
  return page.signals.flatMap((signal) =>
    signal.entries
      .filter((entry) => entry.feature === feature)
      .map((entry) => ({
        name: signal.name,
        summary: entry.summary,
        stale: signal.stale,
        fetchedAt: signal.fetchedAt,
      })),
  );
}

/** One reason the Feature exists: the outcome at the top, and the nodes down to the one that links the work. */
export interface FeatureWhy {
  outcome: OutcomeNode | null;
  /** From under the outcome down to the node that links this Feature or one of its stories. */
  path: OutcomeNode[];
}

/**
 * The research nodes that link the Feature or one of its stories, each walked up its first
 * parent to the outcome it serves. A node with no outcome above it is still a reason, drawn
 * without one — the gap is the Outcomes tab's to name.
 */
export function featureWhy(page: OutcomesPage, feature: number, stories: readonly number[]): FeatureWhy[] {
  const numbers = new Set([feature, ...stories]);
  const byId = new Map(page.nodes.map((n) => [n.id, n]));
  const linked = page.nodes.filter((n) => n.kind !== 'outcome' && n.tickets.some((t) => numbers.has(t.number)));
  const linkedIds = new Set(linked.map((n) => n.id));
  // Of a chain that links twice — a solution and the experiment under it — the topmost stands for both.
  const tops = linked.filter((n) => !ancestors(n, byId).some((a) => linkedIds.has(a.id)));
  const direct = page.nodes.filter((n) => n.kind === 'outcome' && n.tickets.some((t) => numbers.has(t.number)));
  return [
    ...direct.map((outcome) => ({ outcome, path: [] })),
    ...tops.map((node) => {
      const up = ancestors(node, byId);
      const at = up.findIndex((a) => a.kind === 'outcome');
      return at === -1
        ? { outcome: null, path: [...up].reverse().concat(node) }
        : { outcome: up[at] ?? null, path: up.slice(0, at).reverse().concat(node) };
    }),
  ];
}

function ancestors(node: OutcomeNode, byId: ReadonlyMap<string, OutcomeNode>): OutcomeNode[] {
  const out: OutcomeNode[] = [];
  const seen = new Set([node.id]);
  let at = node;
  for (;;) {
    const parent = at.parents[0] === undefined ? undefined : byId.get(at.parents[0].id);
    if (parent === undefined || seen.has(parent.id)) return out;
    seen.add(parent.id);
    out.push(parent);
    at = parent;
  }
}
