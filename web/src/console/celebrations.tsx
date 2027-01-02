import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type RefObject,
} from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import {
  clearTop,
  closedGoals,
  earnedBy,
  newlyClosed,
  parseLook,
  SETTLE_MS,
  UNWATCHED,
  watchQueue,
  type ClosedGoal,
  type LastLook,
} from '../view/celebrate.js';
import { BareButton } from '../components/button.js';
import { Icon } from '../components/icons.js';
import { Ref } from '../components/refs.js';
import { Confetti, RIDE_MS, still } from './confetti.js';
import { TrophyShelf } from './trophyShelf.js';
import { TownPostcard } from '../town/TownPostcard.js';
import { Mascot } from './goalLineMascot.js';

// → docs/spec/needs-you.md#celebrations

const LOOK_KEY = 'lubbdubb.needs.lastLook';
const LISTED = 3;
const LAP_MS = 4200;
const CLOSED_STAY_MS = 10_000;
const ZERO_STAY_MS = 7000;

function readLook(): LastLook | null {
  try {
    return parseLook(localStorage.getItem(LOOK_KEY));
  } catch {
    return null;
  }
}

/** Whether the look was kept: one that was not would be celebrated again on every reading. */
function writeLook(look: LastLook): boolean {
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify(look));
    return true;
  } catch {
    return false;
  }
}

export function useTabVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document !== 'undefined' && !document.hidden);
  useEffect(() => {
    const read = (): void => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, []);
  return visible;
}

export interface ClosedNews {
  goals: ClosedGoal[];
  away: boolean;
}

/** The closed goals to celebrate, marked as seen the moment they are handed over. */
function useClosedNews(view: CockpitView, looking: boolean): [ClosedNews | null, () => void] {
  const [news, setNews] = useState<ClosedNews | null>(null);
  const { state, now } = view;
  useEffect(() => {
    if (!looking) return;
    const { play, away, look } = newlyClosed(closedGoals(state), readLook(), Date.now());
    if (writeLook(look) && play.length > 0) setNews({ goals: play, away });
  }, [state, now, looking]);
  return [news, () => setNews(null)];
}

/** Whether the queue has just emptied in view, until it is put away. */
function useCleared(waiting: number, live: boolean): [boolean, () => void] {
  const [cleared, setCleared] = useState(false);
  const watch = useRef(UNWATCHED);
  useEffect(() => {
    if (waiting > 0) setCleared(false);
    const read = (): boolean => {
      const next = watchQueue(watch.current, { waiting, live, now: Date.now() });
      watch.current = next.watch;
      if (next.cleared) setCleared(true);
      return next.watch.emptySince !== null;
    };
    if (!read()) return;
    const timer = setInterval(() => {
      if (!read()) clearInterval(timer);
    }, SETTLE_MS / 4);
    return () => clearInterval(timer);
  }, [waiting, live]);
  return [cleared, () => setCleared(false)];
}

/** Puts a note away by itself after `ms`, and never while the pointer or the keyboard is on it. */
function useLeaves(
  ms: number,
  onDone: () => void,
): { onMouseEnter: () => void; onMouseLeave: () => void; onFocus: () => void; onBlur: () => void } {
  const [held, setHeld] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => done.current(), ms);
    return () => clearTimeout(timer);
  }, [held, ms]);
  const hold = (): void => setHeld(true);
  const free = (): void => setHeld(false);
  return { onMouseEnter: hold, onMouseLeave: free, onFocus: hold, onBlur: free };
}

function Dismiss({ onDone }: { onDone: () => void }): JSX.Element {
  return (
    <BareButton usage="goal.close" className="cn-party-dismiss" title="Dismiss" aria-label="Dismiss" onClick={onDone}>
      <Icon name="close" size={14} />
    </BareButton>
  );
}

function PartyHat(): JSX.Element {
  return (
    <g className="cn-party-hat" transform="rotate(10 60 36) translate(17 -32) scale(4.4 3.7)">
      <path className="cn-party-hat-cone" d="M2 19 L9 4 L16 19Z" />
      <path className="cn-party-hat-band" d="M4.3 14 H13.7 L14.8 16.4 H3.2Z M6.8 8.7 H11.2 L12.2 10.9 H5.8Z" />
      <circle className="cn-party-hat-band" cx="9" cy="3.2" r="2.4" />
    </g>
  );
}

function Closed({ goal }: { goal: ClosedGoal }): JSX.Element {
  return (
    <>
      <span className="cn-refs">
        <Ref to={goal.ref} />
      </span>
      <em>closed</em>
    </>
  );
}

export function ClosedNote({
  news: { goals, away },
  earned = null,
  onDone,
}: {
  news: ClosedNews;
  /** What the town paid for them, where it has recorded it. */
  earned?: string | null;
  onDone: () => void;
}): JSX.Element {
  const robot = useRef<HTMLSpanElement>(null);
  const [burst, setBurst] = useState(false);
  const leaves = useLeaves(CLOSED_STAY_MS, onDone);
  useEffect(() => {
    if (still()) return;
    const timer = setTimeout(() => setBurst(true), RIDE_MS);
    return () => clearTimeout(timer);
  }, []);
  const only = goals.length === 1 ? goals[0] : undefined;
  const more = goals.length - LISTED;
  return (
    <div className="cn-party-note" {...leaves}>
      <div className="cn-party-head">
        <span className="cn-party-said">
          <b>{away ? 'Since you last looked:' : 'Good news:'}</b>
          {only !== undefined && <Closed goal={only} />}
        </span>
        <Dismiss onDone={onDone} />
      </div>
      <ul className="cn-party-goals">
        {goals.slice(0, LISTED).map((goal) => (
          <li key={goal.ref}>
            {only === undefined && <Closed goal={goal} />}
            <span className="cn-party-title" title={goal.title}>
              {goal.title}
            </span>
          </li>
        ))}
        {more > 0 && <li className="cn-party-more">and {more} more</li>}
      </ul>
      {earned !== null && <p className="cn-party-earned">{earned}</p>}
      <div className="cn-party-track" aria-hidden="true">
        <i className="cn-party-run" />
        <span ref={robot} className="cn-party-rider">
          <span className="cn-gl-worker">
            <Mascot job={null} mood={null} walking hat={<PartyHat />} />
          </span>
        </span>
      </div>
      {burst && <Confetti from={robot} />}
    </div>
  );
}

interface Scene {
  width: number;
  height: number;
  /** Each goal's track as far as its train has run. */
  runs: { left: number; top: number; width: number }[];
}

/** About half a robot, which a light stops short of. */
const BADGE = 15;

function readScene(card: Element): Scene {
  const at = card.getBoundingClientRect();
  const runs = [...card.querySelectorAll('.cn-gl-run:not(.cn-gl-snoozed)')]
    .map((run) => run.getBoundingClientRect())
    .filter((r) => r.height < 2 && r.width > BADGE && r.left < at.right)
    .map((r) => ({
      left: r.left - at.left,
      top: r.top - at.top,
      width: Math.min(r.right - BADGE, at.right) - r.left,
    }));
  return { width: at.width, height: at.height, runs };
}

/** The lap's path: round the card just inside its edge, clockwise from its top left. */
function lapPath(width: number, height: number): string {
  const [l, t, r, b, c] = [10, 10, width - 10, height - 10, 18];
  return `M${l + c},${t} H${r - c} Q${r},${t} ${r},${t + c} V${b - c} Q${r},${b} ${r - c},${b} H${l + c} Q${l},${b} ${l},${b - c} V${t + c} Q${l},${t} ${l + c},${t}`;
}

/** A light along each goal's run, and one rocket round the card. */
function VictoryLap({ card }: { card: () => Element | null }): JSX.Element | null {
  const [scene, setScene] = useState<Scene | null>(null);
  const read = useRef(card);
  useEffect(() => {
    const el = read.current();
    if (el === null || still()) return;
    setScene(readScene(el));
    const timer = setTimeout(() => setScene(null), LAP_MS);
    return () => clearTimeout(timer);
  }, []);
  if (scene === null) return null;
  const lap = { offsetPath: `path("${lapPath(scene.width, scene.height)}")` };
  return (
    <div className="cn-party-scene" aria-hidden="true">
      {scene.runs.map((run, i) => (
        <i
          key={`${String(run.top)}/${String(run.left)}`}
          className="cn-party-light"
          style={{ ...run, '--cn-party-wait': `${String(i * 90)}ms` } as CSSProperties}
        />
      ))}
      <span className="cn-party-lap" style={lap}>
        <span className="cn-gl-worker">
          <Mascot job={null} mood={null} priority />
        </span>
      </span>
    </div>
  );
}

export function ZeroNote({ onDone }: { onDone: () => void }): JSX.Element {
  const words = useRef<HTMLElement>(null);
  const [burst, setBurst] = useState(false);
  const leaves = useLeaves(ZERO_STAY_MS, onDone);
  useEffect(() => {
    if (still()) return;
    const timer = setTimeout(() => setBurst(true), LAP_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="cn-party-note cn-party-zero" {...leaves}>
      <p className="cn-party-head">
        <b ref={words}>Nothing needs you.</b>
        <Dismiss onDone={onDone} />
      </p>
      {burst && <Confetti from={words} />}
    </div>
  );
}

const CONTROLS = '.cn-gl-signal, .cn-gl-worker, .cn-gl-eye, .cn-gl-asleep, .cn-gl-perch';

/** Stands the notes at the card's top right, or as near under it as covers no control. */
function usePlaced(notes: RefObject<HTMLDivElement | null>, card: () => Element | null, showing: string): void {
  const read = useRef(card);
  useLayoutEffect(() => {
    const el = notes.current;
    const line = read.current();
    if (el === null || line === null || showing === '') return;
    el.style.removeProperty('--cn-party-top');
    const at = line.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const boxes = [...line.querySelectorAll(CONTROLS)].map((c) => c.getBoundingClientRect());
    el.style.setProperty('--cn-party-top', `${String(clearTop(box, boxes, at.bottom) - at.top)}px`);
  }, [notes, showing]);
}

/**
 * The page's two one-off celebrations, drawn over the line's card and never in it, and the shelf under it.
 * `waiting` is everything on the page that asks something; `covered` is whether an ask is open over it.
 */
export function Celebrations({
  view,
  waiting,
  covered,
  actions,
}: {
  view: CockpitView;
  waiting: number;
  covered: boolean;
  actions: CockpitActions;
}): JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const notes = useRef<HTMLDivElement>(null);
  const card = (): Element | null => root.current?.parentElement?.querySelector('.cn-gl') ?? null;
  const live = useTabVisible() && view.connected;
  const [news, putAway] = useClosedNews(view, live && !covered);
  const [cleared, quiet] = useCleared(waiting, live);
  const won = useMemo(() => news?.goals.map((g) => g.ref) ?? [], [news]);
  usePlaced(notes, card, `${news === null ? '' : news.goals.map((g) => g.ref).join()}${cleared ? 'zero' : ''}`);
  return (
    <>
      <div ref={root} className="cn-party">
        {cleared && <VictoryLap card={card} />}
        <div ref={notes} className="cn-party-notes" role="status" aria-live="polite">
          {news !== null && (
            <ClosedNote
              key={news.goals.map((g) => g.ref).join()}
              news={news}
              earned={earnedBy(news.goals, view.state.town)}
              onDone={putAway}
            />
          )}
          {cleared && <ZeroNote onDone={quiet} />}
        </div>
      </div>
      {view.state.town === null ? (
        <TrophyShelf view={view} actions={actions} won={won} />
      ) : (
        <TownPostcard town={view.state.town} actions={actions} />
      )}
    </>
  );
}
