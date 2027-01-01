import { useState, type JSX } from 'react';
import { type LineTrain } from '../view/goalLine.js';
import { JOB_WORD } from '../view/robots.js';
import { rainsOn, weatherNext, weatherOf, type Ghost } from '../view/troubles.js';
import { BareButton } from '../components/button.js';
import { waitedFor } from '../components/util.js';
import { x } from './goalLineTracks.js';

// → docs/spec/needs-you.md#trouble-on-the-line

interface SpotProps {
  train: LineTrain;
  y: number;
  at?: number;
}

const spot = ({ train, y, at }: SpotProps): { left: string; top: number } => ({
  left: `${String((at ?? x(train.at)) / 10)}%`,
  top: y,
});

function Sheet(): JSX.Element {
  return (
    <svg aria-hidden="true" width="24" height="29" viewBox="0 0 24 29">
      <path className="cn-ghost-aerial" d="M12 5V2" />
      <circle className="cn-ghost-bulb" cx="12" cy="1.8" r="1.8" />
      <path
        className="cn-ghost-sheet"
        d="M2 15C2 1.5 22 1.5 22 15V28L18.6 24.8L15.4 28.4L12 24.8L8.6 28.4L5.4 24.8L2 28Z"
      />
      <path className="cn-ghost-face" d="M6.8 12.5h3.4v4.4H6.8ZM13.8 12.5h3.4v4.4h-3.4ZM10.4 19.2h3.2v3.6h-3.2Z" />
    </svg>
  );
}

/** The ghost that just left because an agent took the train over, until it has drifted off. */
function useLeaving(ghost: Ghost | null, taken: boolean): [Ghost | null, () => void] {
  const [last, setLast] = useState<{ ghost: Ghost | null; leaving: Ghost | null }>({ ghost, leaving: null });
  if (last.ghost?.agent !== ghost?.agent) setLast({ ghost, leaving: ghost === null && taken ? last.ghost : null });
  return [last.leaving, () => setLast({ ghost, leaving: null })];
}

/** Where an agent died and nobody has taken its work up: its ghost, in place of the train's dot. */
export function Haunt({
  now,
  onAgent,
  ...place
}: SpotProps & { now: number; onAgent: (id: string) => void }): JSX.Element | null {
  const { ghost, working } = place.train;
  const [leaving, gone] = useLeaving(ghost, working.length > 0);
  if (ghost === null)
    return leaving === null ? null : (
      <span className="cn-gl-ghost cn-gl-ghost-leaving" style={spot(place)} aria-hidden="true" onAnimationEnd={gone}>
        <Sheet />
      </span>
    );
  const since = waitedFor(ghost.diedAt, now);
  const title = `The agent ${JOB_WORD[ghost.job]} ${ghost.label} died ${since} ago, and nobody has taken it up — open it`;
  return (
    <BareButton
      usage={{ counted: 'agent.view' }}
      className="cn-gl-ghost"
      style={spot(place)}
      title={title}
      aria-label={title}
      onClick={() => onAgent(ghost.agent)}
    >
      <Sheet />
      <span className="cn-gl-ghost-said">agent died {since} ago</span>
    </BareButton>
  );
}

function Cloud(): JSX.Element {
  return (
    <svg className="cn-gl-cloud" width="30" height="28" viewBox="0 0 30 28">
      <path className="cn-sky-drop" d="M8 15l-2 4" />
      <path className="cn-sky-drop" d="M14 15l-2 4" />
      <path className="cn-sky-drop" d="M20 15l-2 4" />
      <path className="cn-sky-drop" d="M25 15l-2 4" />
      <path className="cn-sky-bolt" d="M18 12L14 18H17L15 23L21 16H18L20 12Z" />
      <path className="cn-sky-cloud" d="M7 14a5 5 0 0 1 .4-10a7 7 0 0 1 12.8-1a5.6 5.6 0 0 1 4 11Z" />
    </svg>
  );
}

function Sun(): JSX.Element {
  return (
    <svg className="cn-gl-sun" width="26" height="26" viewBox="-13 -13 26 26">
      <path
        className="cn-sky-rays"
        d="M0-9V-12M0 9V12M-9 0H-12M9 0H12M-6.4-6.4L-8.5-8.5M6.4 6.4L8.5 8.5M-6.4 6.4L-8.5 8.5M6.4-6.4L8.5-8.5"
      />
      <circle className="cn-sky-sun" r="6.5" />
      <path className="cn-sky-smile" d="M-2.4-1.2v.8M2.4-1.2v.8M-2.6 1.8q2.6 2.4 5.2 0" />
    </svg>
  );
}

/** Just ahead of a train: rain while its CI fails with a robot out in it, then sun for a moment when it passes. */
export function Sky(place: SpotProps): JSX.Element | null {
  const { train } = place;
  const [weather, setWeather] = useState(() => weatherOf(train.ci));
  const next = weatherNext(weather, train.ci);
  if (next !== weather) setWeather(next);
  if (train.asks.length > 0) return null;
  const rain = rainsOn(train);
  if (!rain && !next.sun) return null;
  return (
    <span
      key={rain ? 'rain' : 'sun'}
      className="cn-gl-sky"
      style={spot(place)}
      aria-hidden="true"
      onAnimationEnd={(e) => {
        if (!rain && e.target === e.currentTarget) setWeather({ ...next, sun: false });
      }}
    >
      {rain ? <Cloud /> : <Sun />}
    </span>
  );
}
