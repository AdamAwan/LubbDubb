import { memo, type JSX } from 'react';
import { BareButton } from '../components/button.js';
import type { TownCard } from '../types.js';
import { cardFrontArt } from './art/card.js';
import { duck } from './art/cardScenes.js';
import { BRIGHT, PAPER, box, mix, place } from './art/rig.js';
import { roofIcon } from './art/roofs.js';
import { Drawn } from './Drawn.js';

// → docs/spec/robot-town.md#postcards

/** What the note is written in, as hundredths of the card's width, largest first. */
const HANDS: readonly number[] = [6.6, 6.1, 5.6, 5.2, 4.8, 4.4, 4, 3.7, 3.4, 3.1, 2.8];
const NOTE_WIDTH = 53;
const NOTE_HEIGHT = 57;
const LETTER = 0.43;
const LEADING = 1.14;

const rowsOf = (line: string, hand: number): number =>
  Math.max(1, Math.ceil((line.length * LETTER * hand * 1.06) / NOTE_WIDTH));

/** The largest hand the whole note fits in, wrapped. */
const handFor = (lines: readonly string[]): number =>
  HANDS.find((hand) => lines.reduce((rows, line) => rows + rowsOf(line, hand), 0) * hand * LEADING <= NOTE_HEIGHT) ??
  2.5;

const postmarkDay = (at: string): string =>
  new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

const stampArt = ({ goal, roof }: TownCard): string => {
  const sky = mix(BRIGHT[goal % BRIGHT.length] ?? PAPER, '#2a2350', 0.38);
  const icon = roof === null ? null : roofIcon(roof);
  const scale = icon === null ? 0.62 : Math.min(84 / icon.width, 82 / icon.height);
  return (
    box(3, 3, 78, 98, sky) +
    box(7, 7, 70, 90, 'none', 0, `stroke="${PAPER}" stroke-width="1.5" opacity=".6"`) +
    (icon === null ? duck(38, 80, scale) : place(42, 50 + (icon.height * scale) / 2, scale, icon.art))
  );
};

function Postmark({ card }: { card: TownCard }): JSX.Element {
  const waves = [-13, -1, 11].map((y) => `M35 ${String(y)} q10 -8 20 0 t20 0 t20 0 t20 0`).join('');
  return (
    <g transform="translate(46 62) rotate(-12)" className="tw-postmark">
      <circle r="37" />
      <circle r="28" />
      <path d={waves} />
      <text y="0">{postmarkDay(card.at)}</text>
      <text y="13" className="tw-postmark-goal">
        Goal {card.goal}
      </text>
    </g>
  );
}

export const PostcardFront = memo(function PostcardFront({ card }: { card: TownCard }): JSX.Element {
  const art = cardFrontArt(card.front, { crew: card.crew, score: card.score, seed: card.goal });
  return (
    <svg className="tw-postcard-face" viewBox="0 0 480 320" role="img" aria-label={card.title}>
      <Drawn art={art} />
    </svg>
  );
});

export const PostcardBack = memo(function PostcardBack({ card }: { card: TownCard }): JSX.Element {
  return (
    <div className="tw-postcard-face tw-postcard-back">
      <div className="tw-postcard-note" style={{ fontSize: `${String(handFor(card.lines))}cqw` }}>
        {card.lines.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>
      <div className="tw-postcard-side">
        <svg viewBox="0 0 176 124" aria-hidden="true">
          <g transform="translate(88 6)">
            <rect x="-2" y="-2" width="88" height="108" className="tw-stamp-edge" />
            <Drawn art={stampArt(card)} />
          </g>
          <Postmark card={card} />
        </svg>
        <p className="tw-postcard-to">The Town Hall</p>
        <p className={card.street.length > 24 ? 'tw-postcard-to tw-postcard-to-long' : 'tw-postcard-to'}>
          {card.street}
        </p>
        <p className="tw-postcard-to">Robot Town</p>
      </div>
    </div>
  );
});

/** A card you turn over. Whoever draws it holds which side is up. */
export function Postcard({
  card,
  turned,
  onTurn,
}: {
  card: TownCard;
  turned: boolean;
  onTurn: () => void;
}): JSX.Element {
  return (
    <BareButton
      usage="town.expand"
      className="tw-postcard"
      aria-pressed={turned}
      aria-label={`Postcard from goal ${String(card.goal)}, ${card.title}. ${card.lines.join(' ')}`}
      onClick={onTurn}
    >
      <span className={turned ? 'tw-postcard-sheet tw-turned' : 'tw-postcard-sheet'}>
        <span className="tw-postcard-side-up" aria-hidden={turned}>
          <PostcardFront card={card} />
        </span>
        <span className="tw-postcard-side-down" aria-hidden={!turned}>
          <PostcardBack card={card} />
        </span>
      </span>
    </BareButton>
  );
}
