import type { JSX, ReactNode } from 'react';
import {
  ENDED_MOUTH,
  Hat,
  Held,
  Mug,
  Nightcap,
  Rocket,
  SignStick,
  Specs,
  Toolbox,
  Umbrella,
  Watch,
  hasHat,
} from './goalLineGear.js';
import { OutfitHat, type CrewMember } from './goalLineCrew.js';
import type { RobotJob, RobotMood } from '../view/robots.js';

// → docs/spec/needs-you.md#robots
// Drawn in a box where 60 is the middle and 172 the track, four units to a pixel.

const BEAT = 'M47 120 H53 L57 111 L62 129 L66 120 H74';
/** The beat in the pieces that light one after another. */
const RUN = ['M47 120 H53 L57 111', 'M57 111 L62 129', 'M62 129 L66 120 H74'];

type Eyes = 'open' | 'happy' | 'down' | 'tired' | 'shut' | 'crossed';
type Beat = 'quick' | 'slow' | 'flat';

const EYES = [44, 76] as const;

function Eye({ cx, eyes }: { cx: number; eyes: Eyes }): JSX.Element {
  if (eyes === 'shut') return <path className="cn-bot-line" d={`M${String(cx - 9)} 62 q9 8 18 0`} />;
  if (eyes === 'happy') return <path className="cn-bot-line" d={`M${String(cx - 9)} 66 q9 -11 18 0`} />;
  if (eyes === 'crossed') return <path className="cn-bot-line" d={`M${String(cx - 7)} 55 l14 14 m0 -14 l-14 14`} />;
  const look = eyes === 'down' ? { x: cx - 3, y: 68 } : { x: cx + 3, y: 59 };
  return (
    <>
      <circle className="cn-bot-face" cx={cx} cy={eyes === 'down' ? 66 : 62} r="8.5" />
      {eyes === 'tired' ? (
        <>
          <path className="cn-bot-skin" d={`M${String(cx - 11)} 51 h22 v11 h-22Z`} />
          <path className="cn-bot-line" d={`M${String(cx - 10)} 62 h20`} />
        </>
      ) : (
        <circle className="cn-bot-skin" cx={look.x} cy={look.y} r="2.8" />
      )}
    </>
  );
}

export function Head({ eyes, mouth, aerial, children }: HeadProps): JSX.Element {
  return (
    <g className="cn-bot-head">
      <path className="cn-bot-red" d="M11 52 h12 v22 h-12Z M97 52 h12 v22 h-12Z" />
      {aerial && (
        <>
          <path className="cn-bot-stalk" d="M60 36 V22" />
          <circle className="cn-bot-red cn-bot-lamp" cx="60" cy="17" r="7.5" />
        </>
      )}
      <rect className="cn-bot-skin cn-bot-shell" x="20" y="34" width="80" height="62" rx="19" />
      <g className={eyes === 'tired' ? 'cn-gl-lids' : undefined}>
        {EYES.map((cx) => (
          <Eye key={cx} cx={cx} eyes={eyes} />
        ))}
      </g>
      <path className="cn-bot-line" d={mouth} />
      {children}
    </g>
  );
}

interface HeadProps {
  eyes: Eyes;
  mouth: string;
  /** The aerial, which a hat takes the place of. */
  aerial: boolean;
  children?: ReactNode;
}

export const SMILE = 'M51 80 q9 9 18 0';
export const GRIN = 'M49 79 h22 q0 13 -11 13 t-11 -13Z';
export const LEVEL = 'M52 83 h16';

export function Torso({ beat }: { beat: Beat }): JSX.Element {
  return (
    <>
      <rect className="cn-bot-skin cn-bot-shell" x="38" y="92" width="44" height="50" rx="14" />
      <rect className="cn-bot-face" x="42" y="104" width="36" height="31" rx="7" />
      {beat === 'flat' ? (
        <path className="cn-bot-trace" d="M47 120 H73" />
      ) : (
        <>
          <path className="cn-bot-trace" d={BEAT} />
          {RUN.map((d) => (
            <path key={d} className={`cn-bot-trace cn-bot-pulse cn-bot-pulse-${beat}`} d={d} />
          ))}
        </>
      )}
    </>
  );
}

export function Limb({ d }: { d: string }): JSX.Element {
  return <path className="cn-bot-limb" d={d} />;
}

function Boot({ x, y = 171, left = false }: { x: number; y?: number; left?: boolean }): JSX.Element {
  return (
    <path
      className="cn-bot-red cn-bot-edge"
      transform={`translate(${String(x)} ${String(y)})${left ? ' scale(-1 1)' : ''}`}
      d="M-8 -13 h14 v4 q13 1 13 13 h-27Z"
    />
  );
}

export const Mitt = ({ x, y }: { x: number; y: number }): JSX.Element => (
  <circle className="cn-bot-red" cx={x} cy={y} r="8.5" />
);

export function Legs({ pose }: { pose: 'stand' | 'tap' | 'walk' | 'sit' }): JSX.Element {
  if (pose === 'sit')
    return (
      <>
        <Limb d="M50 138 Q36 142 28 148" />
        <Limb d="M70 138 Q86 142 92 148" />
        <Boot x={26} y={152} left />
        <Boot x={94} y={152} />
      </>
    );
  const walk = pose === 'walk';
  return (
    <>
      <g className={walk ? 'cn-bot-step' : undefined}>
        <Limb d="M51 138 V160" />
        <Boot x={walk ? 53 : 48} left={!walk} />
      </g>
      <g className={walk ? 'cn-bot-step cn-bot-step-off' : pose === 'tap' ? 'cn-gl-feet' : undefined}>
        <Limb d="M69 138 V160" />
        <Boot x={72} />
      </g>
    </>
  );
}

interface Pose {
  job: RobotJob | null;
  mood: RobotMood | null;
  wet?: boolean;
  priority?: boolean;
  /** Walks whatever its job. */
  walking?: boolean;
  /** Thumb up, for an answer. */
  thanks?: boolean;
  /** Worn in place of the job's own. */
  hat?: ReactNode;
  /** Who it is in Robot Town, whose outfit it wears wherever a priority's helmet does not. */
  crew?: CrewMember | null;
}

/** The hand nearer where it came from: its watch, or what its job has it carry. */
function LeftHand({ job, mood, priority }: Pose): JSX.Element {
  if (mood === 'checking')
    return (
      <>
        <Limb d="M42 105 Q16 116 6 98" />
        <Watch />
      </>
    );
  if (priority === true)
    return (
      <>
        <Limb d="M42 104 Q12 96 2 66" />
        <Mitt x={1} y={63} />
      </>
    );
  if (mood === null && job === 'build')
    return (
      <g className="cn-bot-swing">
        <Limb d="M42 104 Q22 114 16 130" />
        <Toolbox />
        <Mitt x={16} y={131} />
      </g>
    );
  return (
    <>
      <Limb d="M42 106 Q18 118 36 134" />
      <Mitt x={37} y={134} />
    </>
  );
}

/** The hand nearer where it is going: the ask's sign, its tea, an umbrella, or its job's tool. */
function RightHand({ job, mood, wet, priority, thanks, crew }: Pose): JSX.Element {
  if (thanks === true)
    return (
      <g className="cn-bot-thumb">
        <Limb d="M79 104 Q112 112 124 78" />
        <path className="cn-bot-thumb-up" d="M122 70 V54" />
        <Mitt x={124} y={74} />
      </g>
    );
  if (mood === 'tea')
    return (
      <>
        <Limb d="M79 106 Q96 124 108 110" />
        <Mug />
        <Mitt x={107} y={112} />
      </>
    );
  if (mood !== null)
    return (
      <>
        <Limb d="M79 104 Q124 112 154 84" />
        <SignStick />
        <Mitt x={154} y={84} />
      </>
    );
  if (wet === true)
    return (
      <>
        <Limb d="M79 104 Q102 112 116 92" />
        <Umbrella />
        <Mitt x={116} y={92} />
      </>
    );
  const held = priority === true ? null : <Held job={job} torch={crew !== undefined && crew !== null} />;
  return (
    <>
      {job === 'plan' && held !== null ? null : (
        <Limb d={held === null ? 'M79 106 Q102 110 110 128' : 'M79 104 Q106 114 120 92'} />
      )}
      {held ?? <Mitt x={111} y={130} />}
    </>
  );
}

const legsOf = ({ job, mood, walking }: Pose): Parameters<typeof Legs>[0]['pose'] =>
  mood === 'tea' ? 'sit' : mood !== null ? 'tap' : walking === true || job === 'build' ? 'walk' : 'stand';

const eyesOf = ({ job, mood, thanks }: Pose): Eyes =>
  thanks === true ? 'happy' : mood === 'tea' ? 'tired' : job === 'plan' && mood === null ? 'down' : 'open';

export function Box({ name, children }: { name?: string; children: ReactNode }): JSX.Element {
  return (
    <svg
      className={name === undefined ? 'cn-bot' : `cn-bot ${name}`}
      aria-hidden="true"
      width="68"
      height="53"
      viewBox="-80 -40 272 212"
    >
      {children}
    </svg>
  );
}

/** What is on its head, and whether its aerial shows: a party hat, its outfit, or its job's hat and what it looks through. */
function wornOn({ job, priority = false, hat, crew = null }: Pose): { worn: ReactNode; aerial: boolean } {
  if (hat === undefined && crew !== null && !priority)
    return { worn: <OutfitHat outfit={crew.outfit} />, aerial: false };
  const worn = (
    <>
      {hat ?? <Hat job={job} priority={priority} />}
      <Specs job={job} />
    </>
  );
  return { worn, aerial: hat === undefined && !priority && !hasHat(job) };
}

/** The mascot at work: dressed for its job, showing how long it has waited, and riding a rocket on a priority goal. */
export function Mascot(pose: Pose): JSX.Element {
  const { mood, priority = false } = pose;
  const { worn, aerial } = wornOn(pose);
  const tea = mood === 'tea';
  const lift = priority ? 'translate(0 -18)' : tea ? 'translate(0 18)' : undefined;
  return (
    <Box {...(priority ? { name: 'cn-bot-flying' } : {})}>
      {priority && <Rocket />}
      <g transform={lift}>
        {!priority && <Legs pose={legsOf(pose)} />}
        <LeftHand {...pose} />
        <Torso beat={mood === null ? 'quick' : 'slow'} />
        <Head eyes={eyesOf(pose)} mouth={pose.thanks === true ? GRIN : mood === null ? SMILE : LEVEL} aerial={aerial}>
          {worn}
        </Head>
        <RightHand {...pose} />
      </g>
      {priority && (
        <>
          <Limb d="M62 122 Q74 142 64 154" />
          <Boot x={66} y={166} />
        </>
      )}
    </Box>
  );
}

/** A snoozed goal's robot, flat out on the track. */
export function Sleeper(): JSX.Element {
  return (
    <Box>
      <g transform="translate(-26 75)">
        <g transform="rotate(-10 60 64)">
          <Head eyes="shut" mouth={LEVEL} aerial={false}>
            <Nightcap />
          </Head>
        </g>
        <path className="cn-gear-night cn-gear-edge" d="M84 97 Q92 58 128 64 Q166 66 172 97Z" />
        <path className="cn-gear-night-band" d="M94 80 Q120 68 162 82" />
        <Boot x={178} y={93} />
      </g>
    </Box>
  );
}

/** The ghost of an agent that died at its work. */
export function Spirit(): JSX.Element {
  return (
    <Box name="cn-bot-spirit">
      <path
        className="cn-bot-skin cn-bot-shell"
        d="M38 100 Q38 92 52 92 H68 Q82 92 82 100 V154 q-7 12 -14 0 q-8 12 -15 0 q-8 12 -15 0Z"
      />
      <rect className="cn-bot-face" x="42" y="104" width="36" height="31" rx="7" />
      <path className="cn-bot-trace" d="M47 120 H73" />
      <Limb d="M42 106 Q18 106 12 88" />
      <Limb d="M79 106 Q102 106 108 88" />
      <Mitt x={12} y={86} />
      <Mitt x={108} y={86} />
      <Head eyes="crossed" mouth={ENDED_MOUTH} aerial />
    </Box>
  );
}
