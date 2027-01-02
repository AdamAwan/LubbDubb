import type { JSX } from 'react';
import type { RobotJob } from '../view/robots.js';

// → docs/spec/needs-you.md#robots
// What the mascot wears and holds, in its own box (`goalLineMascot.tsx`).

export const ENDED_MOUTH = 'M56 83 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0';

export function HardHat(): JSX.Element {
  return (
    <g className="cn-gl-hardhat">
      <path className="cn-gear-gold" d="M14 42 C14 0 106 0 106 42Z" />
      <path className="cn-gear-gold-deep" d="M50 42 V10 q10 -5 20 0 V42Z" />
      <rect className="cn-gear-gold cn-gear-edge" x="5" y="36" width="112" height="12" rx="6" />
    </g>
  );
}

function Deerstalker(): JSX.Element {
  return (
    <g className="cn-gl-deerstalker">
      <path className="cn-gear-tweed" d="M16 42 C16 2 104 2 104 42Z" />
      <path className="cn-gear-check" d="M40 40 V14 M60 40 V10 M80 40 V14 M20 27 H100" />
      <path className="cn-gear-tweed-deep cn-gear-edge" d="M22 35 L-6 50 L24 48Z M98 35 L126 50 L96 48Z" />
      <path className="cn-gear-tweed-deep" d="M52 12 Q42 -4 58 3 Q62 -6 64 3 Q78 -4 68 12Z" />
    </g>
  );
}

function Beret(): JSX.Element {
  return (
    <g className="cn-gl-beret" transform="rotate(-8 60 36)">
      <path className="cn-gear-felt" d="M14 41 C-8 30 6 6 48 5 C96 2 122 22 106 39Z" />
      <path className="cn-gear-felt-stalk" d="M50 6 q0 -8 7 -10" />
    </g>
  );
}

export const Nightcap = (): JSX.Element => (
  <g className="cn-gl-nightcap">
    <path className="cn-gear-night" d="M18 42 C22 8 74 -6 124 28 Q100 20 102 42Z" />
    <circle className="cn-gear-cloth cn-gear-edge" cx="125" cy="31" r="9" />
    <rect className="cn-gear-cloth cn-gear-edge" x="13" y="35" width="94" height="13" rx="6" />
  </g>
);

const HAT: Readonly<Partial<Record<RobotJob, () => JSX.Element>>> = {
  plan: Beret,
  build: HardHat,
  fix: HardHat,
  investigate: Deerstalker,
};

export const hasHat = (job: RobotJob | null): boolean => job !== null && HAT[job] !== undefined;

/** Its job's hat; on a priority goal with a propeller on it, or a beanie where the job gives none. */
export function Hat({ job, priority }: { job: RobotJob | null; priority: boolean }): JSX.Element {
  const Own = job === null ? undefined : HAT[job];
  return (
    <>
      {Own !== undefined && <Own />}
      {priority && Own === undefined && (
        <g className="cn-gl-hat-dome">
          <path className="cn-gear-blue" d="M24 41 C26 6 94 6 96 41Z" />
          <path className="cn-gear-gold" d="M48 41 C48 8 72 8 72 41Z" />
        </g>
      )}
      {priority && (
        <>
          <path className="cn-gear-pole" d="M60 12 V-4" />
          <ellipse className="cn-gear-red cn-gl-hat-blade" cx="60" cy="-5" rx="32" ry="6" />
        </>
      )}
    </>
  );
}

/** What a tester and a reviewer look through, which they keep on while they wait. */
export function Specs({ job }: { job: RobotJob | null }): JSX.Element | null {
  if (job === 'test')
    return (
      <g className="cn-gl-goggles">
        <path className="cn-gear-strap" d="M20 62 H30 M90 62 H100" />
        <path className="cn-gear-goggle" d="M30 48 H90 V66 Q90 76 80 76 H72 L60 68 L48 76 H40 Q30 76 30 66Z" />
      </g>
    );
  if (job !== 'review') return null;
  return (
    <g className="cn-gl-glasses">
      <path className="cn-gear-rim" d="M57 60 q3 -4 6 0" />
      <circle className="cn-gear-rim" cx="44" cy="62" r="14" />
      <circle className="cn-gear-rim" cx="76" cy="62" r="14" />
    </g>
  );
}

export function Toolbox(): JSX.Element {
  return (
    <g className="cn-gl-toolbox">
      <path className="cn-gear-pole" d="M4 140 q12 -16 24 0" />
      <rect className="cn-gear-red cn-gear-edge" x="-14" y="138" width="60" height="28" rx="4" />
      <path className="cn-gear-seam" d="M-12 149 H44" />
    </g>
  );
}

const Spanner = (): JSX.Element => (
  <g className="cn-gl-spanner" transform="translate(127 78) rotate(24)">
    <path className="cn-gear-metal cn-gear-edge" d="M-6 34 V-12 q-13 -7 -10 -25 l9 10 h14 l9 -10 q3 18 -10 25 V34Z" />
  </g>
);

const Flask = (): JSX.Element => (
  <g className="cn-gl-flask">
    <path className="cn-gear-glass" d="M115 40 h18 v24 l18 38 h-54 l18 -38Z" />
    <path className="cn-gear-brew" d="M107 84 h34 l9 17 h-52Z" />
    <circle className="cn-gear-brew cn-gear-bubble" cx="120" cy="32" r="6" />
    <circle className="cn-gear-brew cn-gear-bubble" cx="130" cy="26" r="5" />
  </g>
);

const Magnifier = (): JSX.Element => (
  <g className="cn-gl-magnifier">
    <path className="cn-gear-handle" d="M118 96 L128 72" />
    <circle className="cn-gear-lens" cx="136" cy="50" r="23" />
    <path className="cn-gear-glint" d="M124 46 Q126 36 137 35" />
  </g>
);

const Torch = (): JSX.Element => (
  <g className="cn-gl-torch" transform="rotate(-8 120 91)">
    <path className="cn-gear-beam" d="M153 78 L178 64 V122 L153 106Z" />
    <rect className="cn-gear-torch cn-gear-edge" x="106" y="85" width="34" height="13" rx="4" />
    <path className="cn-gear-gold cn-gear-edge" d="M138 85 L152 78 V106 L138 98Z" />
  </g>
);

const Mitt = ({ x, y }: { x: number; y: number }): JSX.Element => (
  <circle className="cn-bot-red" cx={x} cy={y} r="8.5" />
);

/** A planner works with both hands: the sheet in one, the pencil in the other. */
const Sketch = (): JSX.Element => (
  <g className="cn-gl-sketch">
    <g transform="rotate(-8 6 110)">
      <rect className="cn-gear-cloth cn-gear-edge" x="-34" y="78" width="58" height="68" rx="3" />
      <path className="cn-gear-ink" d="M-23 95 h36 M-23 110 h24 M-23 125 h32" />
    </g>
    <g className="cn-gear-pencil">
      <path className="cn-bot-limb" d="M79 106 Q104 132 66 122" />
      <path className="cn-gear-gold cn-gear-edge" d="M14 98 L26 90 L80 122 L72 134 L20 104Z" />
      <Mitt x={66} y={122} />
    </g>
  </g>
);

const TOOL: Readonly<Partial<Record<RobotJob, () => JSX.Element>>> = {
  build: Spanner,
  fix: Spanner,
  review: Magnifier,
  test: Flask,
};

/** The tool its job puts in its hand, and the hand on it; its own two empty hands where the job has none. `torch` gives an investigator one. */
export function Held({ job, torch = false }: { job: RobotJob | null; torch?: boolean }): JSX.Element {
  if (job === 'plan') return <Sketch />;
  const Tool = job === null ? undefined : torch && job === 'investigate' ? Torch : TOOL[job];
  return (
    <>
      {Tool !== undefined && <Tool />}
      <Mitt x={120} y={91} />
    </>
  );
}

/** The stick of the sign that carries the ask's number, which the stop itself draws. */
export const SignStick = (): JSX.Element => <path className="cn-gear-stick cn-gl-sign" d="M154 98 V44" />;

export const Watch = (): JSX.Element => (
  <g className="cn-gl-watch">
    <circle className="cn-gear-dial" cx="2" cy="84" r="19" />
    <path className="cn-gear-hand" d="M2 84 V72" />
    <path className="cn-gear-hand-short" d="M2 84 H10" />
  </g>
);

export const Mug = (): JSX.Element => (
  <g className="cn-gl-tea">
    <path className="cn-gear-cup-ear" d="M132 92 q14 0 12 11 q-2 9 -14 7" />
    <path className="cn-gear-cloth cn-gear-edge" d="M99 85 h35 v19 q0 16 -17 16 t-18 -16Z" />
    <path className="cn-gear-steam" d="M109 76 q-8 -8 0 -16 t0 -15" />
    <path className="cn-gear-steam" d="M124 76 q-8 -8 0 -16 t0 -15" />
  </g>
);

/** Held out in front, where the weather is. */
export const Umbrella = (): JSX.Element => (
  <g className="cn-gl-umbrella" transform="rotate(22 116 92)">
    <path className="cn-gear-pole" d="M116 104 V18" />
    <path
      className="cn-gear-canopy cn-gear-edge"
      d="M62 40 C66 -8 166 -8 170 40 Q157 31 143 40 Q130 31 116 40 Q102 31 89 40 Q75 31 62 40Z"
    />
    <path className="cn-gear-gold" d="M116 4 C101 10 92 22 89 40 Q102 31 116 40 Q130 31 143 40 C140 22 131 10 116 4Z" />
  </g>
);

/** What an agent on a priority goal rides. */
export const Rocket = (): JSX.Element => (
  <g className="cn-gl-rocket">
    <path className="cn-gear-flame" d="M-22 130 Q-54 120 -78 140 Q-52 158 -22 152Z" />
    <path className="cn-gear-gold cn-gear-flame-core" d="M-22 134 Q-40 130 -54 140 Q-40 151 -22 148Z" />
    <path className="cn-gear-red" d="M-18 120 L-42 98 L14 118Z M-18 162 L-40 172 L14 164Z" />
    <path
      className="cn-gear-hull cn-gear-edge"
      d="M-22 116 H98 Q138 120 152 141 Q138 162 98 166 H-22 Q-30 141 -22 116Z"
    />
    <path className="cn-gear-red" d="M116 121 Q142 128 152 141 Q142 154 116 161Z" />
  </g>
);
