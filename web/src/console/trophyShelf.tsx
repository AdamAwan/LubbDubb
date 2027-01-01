import { useEffect, useMemo, useRef, useState, type JSX, type RefObject } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import { trophies, type Trophy, type TrophySize } from '../view/trophies.js';
import { plural } from '../view/plural.js';
import { BareButton } from '../components/button.js';
import { Card, CardHead } from '../components/kit.js';
import { RIDE_MS, still } from './confetti.js';

// → docs/spec/needs-you.md#the-trophy-shelf

const WIDTH: Readonly<Record<TrophySize, number>> = { medal: 22, silver: 30, gold: 42 };
const FLIGHT_MS = 1100;

function Medal(): JSX.Element {
  return (
    <>
      <path className="cn-trophy-ribbon" d="M6 0H11L15 9L19 0H24L17 17H13Z" />
      <circle className="cn-trophy-metal" cx="15" cy="24" r="10" />
      <circle className="cn-trophy-ring" cx="15" cy="24" r="6.5" />
    </>
  );
}

function Cup(): JSX.Element {
  return (
    <>
      <path className="cn-trophy-ears" d="M7 7H2.5Q2 16 10 17M23 7H27.5Q28 16 20 17" />
      <path className="cn-trophy-metal" d="M6 3H24V11Q23.5 21 15 22Q6.5 21 6 11Z" />
      <path className="cn-trophy-glint" d="M9.5 5.5V11Q9.8 15 12 17" />
      <path className="cn-trophy-stem" d="M13 21.5H17L18.5 28H11.5Z" />
      <path className="cn-trophy-foot" d="M7.5 27.5H22.5V34H7.5Z" />
    </>
  );
}

const day = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

const wordsOf = ({ ref, title, closedAt, parts }: Trophy): string =>
  `#${ref.replace('issue:', '')} ${title} · closed ${day(closedAt)}${parts > 1 ? ` · ${plural(parts, 'part')}` : ''}`;

/** Flies each newly won trophy from where the party's robot finished down to its place on the shelf. */
function useFlight(shelf: RefObject<HTMLUListElement | null>, won: readonly string[]): void {
  useEffect(() => {
    if (won.length === 0 || still()) return;
    const from = document.querySelector('.cn-party-track')?.getBoundingClientRect();
    const flying = won.flatMap((ref) => {
      const cup = shelf.current?.querySelector(`[data-goal="${ref}"] svg`);
      if (cup === null || cup === undefined || from === undefined) return [];
      const to = cup.getBoundingClientRect();
      const [dx, dy] = [from.right - to.left, from.top - to.top];
      const frames = Array.from({ length: 21 }, (_, i) => {
        const left = 1 - i / 20;
        const lift = 60 * Math.sin(Math.PI * left);
        return {
          transform: `translate(${String(dx * left)}px, ${String(dy * left - lift)}px) rotate(${String(360 * left)}deg)`,
          opacity: i === 0 ? 0 : 1,
        };
      });
      return [cup.animate(frames, { duration: FLIGHT_MS, delay: RIDE_MS, easing: 'ease-in', fill: 'backwards' })];
    });
    return () => flying.forEach((flight) => flight.cancel());
  }, [shelf, won]);
}

/** A trophy for every goal closed lately; nothing at all where none was. */
export function TrophyShelf({
  view,
  actions,
  won,
}: {
  view: CockpitView;
  actions: CockpitActions;
  /** The goals being celebrated now, whose trophies fly in. */
  won: readonly string[];
}): JSX.Element | null {
  const shelf = useRef<HTMLUListElement>(null);
  const all = useMemo(() => trophies(view.state, view.now), [view.state, view.now]);
  const [pointed, setPointed] = useState<string | null>(null);
  useFlight(shelf, won);
  if (all.length === 0) return null;
  const at = all.find((t) => t.ref === pointed);
  return (
    <Card className="cn-trophies">
      <CardHead
        title="Trophy shelf"
        note={at === undefined ? `${plural(all.length, 'goal')} closed in the last 30 days` : wordsOf(at)}
      />
      <ul ref={shelf} className="cn-trophy-shelf">
        {all.map((trophy) => (
          <li key={trophy.ref} data-goal={trophy.ref}>
            <BareButton
              usage={{ counted: 'goal.view' }}
              className={`cn-trophy cn-trophy-${trophy.size}`}
              aria-label={`${wordsOf(trophy)} — open it`}
              onClick={() => actions.selectGoal(trophy.ref)}
              onMouseEnter={() => setPointed(trophy.ref)}
              onMouseLeave={() => setPointed(null)}
              onFocus={() => setPointed(trophy.ref)}
              onBlur={() => setPointed(null)}
            >
              <svg aria-hidden="true" width={WIDTH[trophy.size]} viewBox="0 0 30 34">
                {trophy.size === 'medal' ? <Medal /> : <Cup />}
              </svg>
            </BareButton>
          </li>
        ))}
      </ul>
    </Card>
  );
}
