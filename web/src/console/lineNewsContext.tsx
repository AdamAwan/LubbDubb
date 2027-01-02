import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, JSX, ReactNode } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { GoalLine, LineTrain } from '../view/goalLine.js';
import {
  NO_NEWS,
  finishedAgents,
  lineNews,
  parseLineLook,
  type LineLook,
  type LineNews,
  type Move,
} from '../view/lineNews.js';
import { useTabVisible } from './celebrations.js';

// → docs/spec/needs-you.md#what-moved

const LOOK_KEY = 'lubbdubb.needs.lastLine';
/** Longer than any of the animations it drives. */
const NEWS_MS = 7000;

function readLook(): LineLook | null {
  try {
    return parseLineLook(localStorage.getItem(LOOK_KEY));
  } catch {
    return null;
  }
}

/** Whether the look was kept: one that was not would be played again on every reading. */
function writeLook(look: LineLook): boolean {
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify(look));
    return true;
  } catch {
    return false;
  }
}

interface Seen extends LineNews {
  /** Whether the operator can see the line now. */
  looking: boolean;
  /** Whether the operator has had this ask open since the page loaded. */
  opened: (ask: string) => boolean;
}

export const LineNewsContext = createContext<Seen>({ ...NO_NEWS, looking: false, opened: () => false });

/** What moved on the line since this browser last had it in view, for as long as it takes to play. */
function useLineNews(view: CockpitView, line: GoalLine, looking: boolean, open: string | null): Seen {
  const [news, setNews] = useState<LineNews>(NO_NEWS);
  const ids = useRef(new Set<string>());
  useEffect(() => {
    if (open !== null) ids.current.add(open);
  }, [open]);
  const { agents } = view.state;
  useLayoutEffect(() => {
    if (!looking) return;
    const { moves, carried, look } = lineNews(line, readLook(), finishedAgents(agents));
    if (!writeLook(look) || moves.size + carried.size === 0) return;
    setNews((was) => ({
      moves: new Map([...was.moves, ...moves]),
      carried: new Set([...was.carried, ...carried]),
    }));
  }, [line, agents, looking]);
  useEffect(() => {
    if (news === NO_NEWS) return;
    const timer = setTimeout(() => setNews(NO_NEWS), NEWS_MS);
    return () => clearTimeout(timer);
  }, [news]);
  return useMemo(() => ({ ...news, looking, opened: (ask) => ids.current.has(ask) }), [news, looking]);
}

/** Gives the line its news. `open` is the ask in front of it, which hides it. */
export function LineNewsProvider({
  view,
  line,
  open,
  children,
}: {
  view: CockpitView;
  line: GoalLine;
  open: string | null;
  children: ReactNode;
}): JSX.Element {
  const looking = useTabVisible() && view.connected && open === null;
  return <LineNewsContext.Provider value={useLineNews(view, line, looking, open)}>{children}</LineNewsContext.Provider>;
}

/** The move to play on a train, where its robot is the one that made it and no ask has stopped it. */
export function useMove(train: LineTrain): Move | null {
  const move = useContext(LineNewsContext).moves.get(train.key);
  if (move === undefined || train.asks.length > 0) return null;
  return move.agent === train.working[0] && move.to === train.at ? move : null;
}

/** The classes and the two ends of a move, in the map's own per cent. */
export function moving(move: Move, x: (station: number) => number): { name: string; style: CSSProperties } {
  const style = { '--cn-gl-from': `${String(x(move.from) / 10)}%`, '--cn-gl-to': `${String(x(move.to) / 10)}%` };
  return { name: move.over === null ? 'cn-gl-walks' : 'cn-gl-walks cn-gl-takes-over', style: style as CSSProperties };
}
