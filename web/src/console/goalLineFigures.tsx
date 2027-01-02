import type { CSSProperties, JSX } from 'react';
import type { Greeting } from '../view/greeting.js';
import { Box, GRIN, Head, LEVEL, Legs, Limb, Mitt, SMILE, Torso } from './goalLineMascot.js';
import { HardHat, Mug, Nightcap } from './goalLineGear.js';

// → docs/spec/needs-you.md#robots
// The mascot off the job: in the same box, with the same parts.

const OH = 'M56 82 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0';

const Arm = ({ d, x, y }: { d: string; x: number; y: number }): JSX.Element => (
  <>
    <Limb d={d} />
    <Mitt x={x} y={y} />
  </>
);

const LeftDown = (): JSX.Element => <Arm d="M42 106 Q18 118 36 134" x={37} y={134} />;
const RightDown = (): JSX.Element => <Arm d="M79 106 Q102 110 110 128" x={111} y={130} />;

/** A merged part's robot, its block held over its head. */
export function BlockCarrier(): JSX.Element {
  return (
    <Box>
      <Legs pose="walk" />
      <Torso beat="quick" />
      <Head eyes="happy" mouth={GRIN} aerial={false}>
        <HardHat />
      </Head>
      <g className="cn-bot-block">
        <rect className="cn-gear-brick cn-gear-edge" x="34" y="-50" width="52" height="46" rx="8" />
        <path className="cn-bot-line" d="M47 -28 l9 9 l17 -19" />
      </g>
      <Arm d="M42 104 Q-2 76 26 -6" x={27} y={-8} />
      <Arm d="M79 104 Q122 76 94 -6" x={93} y={-8} />
    </Box>
  );
}

/** A goal's supervisor: eyebrows, a tie and a clipboard. */
export function Boss({ thinking }: { thinking: boolean }): JSX.Element {
  return (
    <Box name="cn-bot-boss">
      <Legs pose="stand" />
      <Torso beat="slow" />
      <path className="cn-gear-tie cn-gear-edge" d="M54 97 h12 l-3 9 l6 24 l-9 9 l-9 -9 l6 -24Z" />
      <Head eyes={thinking ? 'down' : 'open'} mouth={thinking ? LEVEL : GRIN} aerial>
        <path className="cn-bot-line" d="M33 48 q10 -7 21 -1 M66 47 q11 -6 21 1" />
      </Head>
      <g transform="rotate(8 104 112)">
        <rect className="cn-gear-board cn-gear-edge" x="82" y="82" width="48" height="60" rx="4" />
        <rect className="cn-gear-cloth" x="88" y="91" width="36" height="45" />
        <rect className="cn-gear-metal" x="97" y="77" width="18" height="10" rx="3" />
        <path className="cn-gear-tick" d="M94 104 l3 3 l6 -7 M94 121 l3 3 l6 -7 M109 104 h9 M109 121 h9" />
      </g>
      <Arm d="M79 106 Q92 126 100 122" x={101} y={122} />
      {thinking ? <LeftDown /> : <Arm d="M42 104 Q8 100 -2 82" x={-3} y={80} />}
    </Box>
  );
}

/** A free agent on the bench, with what it passes the time with. */
export function Sitter({ seat, asleep }: { seat: number; asleep: boolean }): JSX.Element {
  const pastime = asleep ? 2 : seat % 3;
  return (
    <Box>
      <Legs pose="sit" />
      <LeftDown />
      <Torso beat="slow" />
      <Head eyes={asleep ? 'shut' : pastime === 1 ? 'down' : 'open'} mouth={asleep ? LEVEL : SMILE} aerial={!asleep}>
        {asleep && <Nightcap />}
      </Head>
      {pastime === 0 && (
        <>
          <Limb d="M79 106 Q96 124 108 110" />
          <Mug />
          <Mitt x={107} y={112} />
        </>
      )}
      {pastime === 1 && (
        <>
          <g className="cn-bot-cards">
            <rect
              className="cn-gear-cloth cn-gear-edge"
              x="22"
              y="98"
              width="26"
              height="36"
              transform="rotate(-16 35 134)"
            />
            <rect
              className="cn-gear-cloth cn-gear-edge"
              x="36"
              y="98"
              width="26"
              height="36"
              transform="rotate(8 49 134)"
            />
            <path className="cn-gear-red" d="M50 110 l5 7 l-5 7 l-5 -7Z" />
          </g>
          <Arm d="M79 106 Q92 132 62 126" x={60} y={126} />
        </>
      )}
      {pastime === 2 && <RightDown />}
    </Box>
  );
}

/** An agent that has just been given work, off the bench. */
export function OffToWork(): JSX.Element {
  return (
    <Box>
      <Legs pose="walk" />
      <LeftDown />
      <Torso beat="quick" />
      <Head eyes="open" mouth={GRIN} aerial={false}>
        <HardHat />
      </Head>
      <Arm d="M79 104 Q116 96 120 66" x={120} y={62} />
    </Box>
  );
}

const PILE = 9;

function Pile({ asks, urgent }: { asks: number; urgent: number }): JSX.Element {
  const shown = Math.min(asks, PILE);
  return (
    <g className="cn-bot-pile">
      {Array.from({ length: shown }, (_, i) => {
        const row = Math.floor(i / 3);
        const more = i === PILE - 1 && asks > PILE;
        const at = { x: 120 + (i % 3) * 29 + (row % 2) * 5, y: 106 - row * 27 };
        return (
          <g key={i} transform={`translate(${String(at.x)} ${String(at.y)})`}>
            <g className="cn-bot-ask" style={{ '--cn-bot-n': i } as CSSProperties}>
              <circle className={i < urgent ? 'cn-gear-red cn-gear-edge' : 'cn-gear-ask cn-gear-edge'} r="14" />
              <text className="cn-bot-ask-n" y="6">
                {more ? `+${String(asks - PILE + 1)}` : i + 1}
              </text>
            </g>
          </g>
        );
      })}
    </g>
  );
}

/** Home's mascot, by its mood. */
export function Greeter({ mood, asks, urgent }: GreeterProps): JSX.Element {
  const asleep = mood === 'asleep';
  const busy = mood === 'busy';
  return (
    <Box name={`cn-bot-greeter cn-bot-${mood}`}>
      <g transform={asleep ? 'translate(0 18)' : undefined}>
        <Legs pose={asleep ? 'sit' : 'stand'} />
        {busy ? <Arm d="M42 106 Q70 150 106 134" x={106} y={134} /> : <LeftDown />}
        <Torso beat={mood === 'calm' || busy ? 'quick' : 'slow'} />
        <Head
          eyes={asleep ? 'shut' : mood === 'look' ? 'down' : 'open'}
          mouth={asleep || mood === 'lost' ? LEVEL : busy ? OH : mood === 'calm' ? GRIN : SMILE}
          aerial={!asleep}
        >
          {asleep && <Nightcap />}
        </Head>
        {mood === 'calm' ? (
          <g className="cn-bot-wave">
            <Arm d="M79 104 Q118 100 122 64" x={122} y={60} />
          </g>
        ) : busy ? (
          <>
            <Pile asks={asks} urgent={urgent} />
            <Arm d="M79 106 Q112 132 146 126" x={147} y={126} />
          </>
        ) : (
          <RightDown />
        )}
      </g>
    </Box>
  );
}

interface GreeterProps {
  mood: Greeting['mood'];
  asks: number;
  urgent: number;
}
