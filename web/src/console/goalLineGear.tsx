import type { JSX } from 'react';
import type { RobotJob, RobotMood } from '../view/robots.js';

// → docs/spec/needs-you.md#robots
// Every path is drawn in the Logo's own 120-unit box, over the 18px logo.

const TILT = 'translate(0 8) rotate(8 60 -25)';

function HardHat(): JSX.Element {
  return (
    <g className="cn-gl-hardhat" transform={TILT}>
      <path className="cn-gear-gold" d="M2 -22 C2 -98 118 -98 118 -22Z" />
      <path className="cn-gear-gold-deep" d="M47 -22 V-82 C52 -86 68 -86 73 -82 V-22Z" />
      <rect className="cn-gear-gold cn-gear-edge" x="-16" y="-30" width="152" height="16" rx="8" />
    </g>
  );
}

function Deerstalker(): JSX.Element {
  return (
    <g className="cn-gl-deerstalker" transform={TILT}>
      <path className="cn-gear-tweed cn-gear-edge" d="M4 -20 C4 -94 116 -94 116 -20Z" />
      <path className="cn-gear-check" d="M34 -24 V-68 M60 -24 V-74 M86 -24 V-68 M12 -46 H108" />
      <path className="cn-gear-tweed-deep cn-gear-edge" d="M14 -34 L-32 -8 L18 -12Z M106 -34 L152 -8 L102 -12Z" />
      <path className="cn-gear-tweed-deep" d="M50 -72 Q36 -96 58 -86 Q62 -100 64 -86 Q86 -96 70 -72Z" />
    </g>
  );
}

function Beret(): JSX.Element {
  return (
    <g className="cn-gl-beret" transform="translate(0 8) rotate(-9 60 -20)">
      <path
        className="cn-gear-felt cn-gear-edge"
        d="M4 -14 C-38 -26 -16 -76 46 -78 C112 -82 156 -46 130 -18 Q118 -10 106 -12Z"
      />
      <path className="cn-gear-felt-stalk" d="M56 -76 q2 -16 12 -18" />
      <path className="cn-gear-felt-band" d="M8 -12 Q56 -24 106 -12" />
    </g>
  );
}

function Sketch(): JSX.Element {
  return (
    <g className="cn-gl-sketch">
      <path className="cn-gear-cloth cn-gear-edge" d="M-132 46 h76 v92 h-76Z" />
      <path className="cn-gear-ink" d="M-118 74 h46 M-118 96 h34" />
      <path className="cn-gear-gold cn-gear-edge cn-gear-pencil" d="M-104 116 L-96 90 L-42 36 L-24 54 L-78 108Z" />
    </g>
  );
}

/** Held out in front, where the weather is. */
function Umbrella(): JSX.Element {
  return (
    <g className="cn-gl-umbrella" transform="translate(36 14) rotate(38 104 60)">
      <path className="cn-gear-pole" d="M104 112 V-50" />
      <path
        className="cn-gear-canopy cn-gear-edge"
        d="M8 -18 C14 -102 194 -102 200 -18 Q176 -36 152 -18 Q128 -36 104 -18 Q80 -36 56 -18 Q32 -36 8 -18Z"
      />
      <path
        className="cn-gear-gold"
        d="M104 -81 C78 -72 62 -48 56 -18 Q80 -36 104 -18 Q128 -36 152 -18 C146 -48 130 -72 104 -81Z"
      />
    </g>
  );
}

function Magnifier(): JSX.Element {
  return (
    <g className="cn-gl-magnifier">
      <path className="cn-gear-handle" d="M128 130 L152 160" />
      <circle className="cn-gear-lens" cx="104" cy="102" r="36" />
      <path className="cn-gear-glint" d="M84 96 Q88 80 104 79" />
    </g>
  );
}

function Flask(): JSX.Element {
  return (
    <g className="cn-gl-flask">
      <path className="cn-gear-glass" d="M-96 44 h32 v38 l26 54 h-84 l26 -54Z" />
      <path className="cn-gear-brew" d="M-103 100 h46 l15 31 h-76Z" />
      <circle className="cn-gear-brew cn-gear-bubble" cx="-88" cy="34" r="9" />
      <circle className="cn-gear-brew cn-gear-bubble" cx="-72" cy="36" r="7" />
    </g>
  );
}

function Coat(): JSX.Element {
  return (
    <g className="cn-gl-coat">
      <path className="cn-gear-cloth cn-gear-edge" d="M-26 102 Q60 188 146 102 L154 152 Q60 210 -34 152Z" />
      <path className="cn-gear-lapel" d="M60 150 L34 126 L26 160Z M60 150 L86 126 L94 160Z" />
    </g>
  );
}

function Feet(): JSX.Element {
  return (
    <g className="cn-gl-feet">
      <ellipse className="cn-gear-metal cn-gear-edge" cx="94" cy="164" rx="30" ry="15" />
      <ellipse className="cn-gear-metal cn-gear-edge cn-gear-tap" cx="26" cy="164" rx="30" ry="15" />
    </g>
  );
}

function Watch(): JSX.Element {
  return (
    <g className="cn-gl-watch">
      <path className="cn-gear-arm" d="M-26 92 Q-84 96 -88 44" />
      <circle className="cn-gear-dial" cx="-90" cy="8" r="40" />
      <path className="cn-gear-hand" d="M-90 8 V-20" />
      <path className="cn-gear-hand-short" d="M-90 8 H-72" />
    </g>
  );
}

function Tea(): JSX.Element {
  return (
    <g className="cn-gl-tea">
      <rect className="cn-gear-tweed cn-gear-edge" x="-36" y="150" width="192" height="20" rx="7" />
      <path className="cn-gear-leg" d="M-10 170 V190 M130 170 V190" />
      <path className="cn-gear-cup-ear" d="M-134 72 q-34 0 -30 24 q4 18 34 14" />
      <path className="cn-gear-cloth cn-gear-edge" d="M-138 58 h86 v36 q0 40 -43 40 q-43 0 -43 -40Z" />
      <rect className="cn-gear-tweed" x="-130" y="62" width="70" height="13" />
      <path className="cn-gear-steam" d="M-114 44 q-14 -16 0 -32 t0 -30" />
      <path className="cn-gear-steam" d="M-78 44 q-14 -16 0 -32 t0 -30" />
    </g>
  );
}

function Lids({ shut }: { shut: boolean }): JSX.Element {
  const low = shut ? 64 : 58;
  return (
    <g className="cn-gl-lids">
      <path className="cn-gear-lid" d={`M34 48 h20 V${low} h-20Z M66 48 h20 V${low} h-20Z`} />
      <path className="cn-gear-lash" d={`M35 ${low} H53 M67 ${low} H85`} />
      {shut && <path className="cn-gear-lid" d="M34 66 h20 v3 h-20Z M66 66 h20 v3 h-20Z" />}
    </g>
  );
}

/** A robot with a watch or a cup in that hand has put its flask or its sketch down. */
const handFree = (mood: RobotMood | null): boolean => mood === null || mood === 'tapping';

const HAT: Readonly<Partial<Record<RobotJob, () => JSX.Element>>> = {
  plan: Beret,
  build: HardHat,
  fix: HardHat,
  investigate: Deerstalker,
};

/** Whether a job's item sits on the robot's head, where a priority goal's propeller then goes. */
export const hasHat = (job: RobotJob | null): boolean => job !== null && HAT[job] !== undefined;

const HELD: Readonly<Partial<Record<RobotJob, () => JSX.Element>>> = { plan: Sketch, test: Flask };

/** How a robot passes its wait. */
function Waiting({ mood }: { mood: RobotMood }): JSX.Element {
  if (mood === 'tea') return <Tea />;
  return (
    <>
      <Feet />
      {mood === 'checking' && <Watch />}
    </>
  );
}

/** What a robot wears for its job, how it waits for an answer, and its umbrella when it rains. */
export function Gear({
  job,
  mood,
  wet = false,
}: {
  job: RobotJob | null;
  mood: RobotMood | null;
  wet?: boolean;
}): JSX.Element | null {
  if (job === null && mood === null && !wet) return null;
  const Hat = job === null ? undefined : HAT[job];
  const Held = job === null || !handFree(mood) ? undefined : HELD[job];
  return (
    <svg className="cn-gl-gear" aria-hidden="true" width="18" height="18" viewBox="0 0 120 120">
      {mood === 'tea' && <Lids shut={false} />}
      {job === 'test' && <Coat />}
      {Held !== undefined && <Held />}
      {mood !== null && <Waiting mood={mood} />}
      {Hat !== undefined && <Hat />}
      {job === 'review' && <Magnifier />}
      {wet && <Umbrella />}
    </svg>
  );
}

/** A sleeping robot's shut eyes and its nightcap. */
export function Nightcap(): JSX.Element {
  return (
    <svg className="cn-gl-gear" aria-hidden="true" width="18" height="18" viewBox="0 0 120 120">
      <Lids shut />
      <g className="cn-gl-nightcap" transform="translate(0 7) rotate(6 60 -25)">
        <path className="cn-gear-night cn-gear-edge" d="M4 -22 C18 -102 92 -114 152 -50 C114 -66 110 -40 116 -22Z" />
        <path className="cn-gear-night-band" d="M34 -62 Q66 -52 100 -66" />
        <rect className="cn-gear-cloth cn-gear-edge" x="-8" y="-34" width="134" height="20" rx="10" />
        <circle className="cn-gear-cloth cn-gear-edge" cx="154" cy="-42" r="17" />
      </g>
    </svg>
  );
}
