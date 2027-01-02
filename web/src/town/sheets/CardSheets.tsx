import { useEffect, useRef, useState, type JSX } from 'react';
import { BareButton, Button } from '../../components/button.js';
import { Ref } from '../../components/refs.js';
import type { TownCard } from '../../types.js';
import type { TownOpen } from '../open.js';
import { Postcard, PostcardFront } from '../Postcard.js';
import { Sheet, shortDay } from './parts.js';

// → docs/spec/robot-town.md#the-album

type Open = (open: TownOpen | null) => void;

const AT_ONCE = 6;

const monthOf = (iso: string): string => new Date(iso).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

function byMonth(cards: readonly TownCard[]): { month: string; cards: { card: TownCard; at: number }[] }[] {
  const months: { month: string; cards: { card: TownCard; at: number }[] }[] = [];
  cards.forEach((card, at) => {
    const month = monthOf(card.at);
    const last = months[months.length - 1];
    if (last?.month === month) last.cards.push({ card, at });
    else months.push({ month, cards: [{ card, at }] });
  });
  return months;
}

/** Draws the card once it comes near the window, and keeps it. */
function Front({ card, now }: { card: TownCard; now: boolean }): JSX.Element {
  const place = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(now);
  useEffect(() => {
    const el = place.current;
    if (near || el === null) return;
    const watch = new IntersectionObserver(
      (seen) => {
        if (seen.some((each) => each.isIntersecting)) setNear(true);
      },
      { rootMargin: '400px' },
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, [near]);
  return (
    <span ref={place} className="ts-front">
      {near && <PostcardFront card={card} />}
    </span>
  );
}

export function AlbumSheet({ cards, onOpen }: { cards: readonly TownCard[]; onOpen: Open }): JSX.Element {
  return (
    <Sheet title="Postcards" size="wide" onClose={() => onOpen(null)}>
      {cards.length === 0 && <p className="ts-dim">None yet. Every goal that finishes sends one.</p>}
      {byMonth(cards).map(({ month, cards: sent }) => (
        <section key={month}>
          <h4>{month}</h4>
          <ul className="ts-album">
            {sent.map(({ card, at }) => (
              <li key={card.goal}>
                <BareButton
                  usage="town.expand"
                  className="ts-card"
                  aria-label={`Postcard from goal ${card.goal}: ${card.title}`}
                  onClick={() => onOpen(`card:${card.goal}`)}
                >
                  <Front card={card} now={at < AT_ONCE} />
                </BareButton>
                <span className="ts-caption">
                  <Ref to={`issue:${card.goal}`} />
                  <span title={card.title}>{card.title}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Sheet>
  );
}

const typing = (at: EventTarget | null): boolean =>
  at instanceof HTMLElement && at.closest('input, textarea, select') !== null;

/** Left and right go through the album, as the two buttons do. */
function useArrows(newer: TownCard | undefined, older: TownCard | undefined, go: (card: TownCard) => void): void {
  const latest = useRef({ newer, older, go });
  useEffect(() => {
    latest.current = { newer, older, go };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || typing(event.target)) return;
      const { newer: left, older: right, go: to } = latest.current;
      const next = event.key === 'ArrowLeft' ? left : event.key === 'ArrowRight' ? right : undefined;
      if (next === undefined) return;
      event.preventDefault();
      to(next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function CardSheet({
  card,
  cards,
  onOpen,
}: {
  card: TownCard;
  cards: readonly TownCard[];
  onOpen: Open;
}): JSX.Element {
  const [turned, setTurned] = useState<number | null>(null);
  const at = cards.findIndex((each) => each.goal === card.goal);
  const [newer, older] = [cards[at - 1], cards[at + 1]];
  const go = (to: TownCard): void => onOpen(`card:${to.goal}`);
  useArrows(newer, older, go);
  return (
    <Sheet title="Postcard" label={`Postcard from goal ${card.goal}`} onClose={() => onOpen(null)}>
      <p className="ts-asked">
        <Ref to={`issue:${card.goal}`} /> <b>{card.title}</b>
        <time dateTime={card.at}>{shortDay(card.at)}</time>
      </p>
      <Postcard
        key={card.goal}
        card={card}
        turned={turned === card.goal}
        onTurn={() => setTurned(turned === card.goal ? null : card.goal)}
      />
      <div className="ts-turns">
        <Button usage="town.expand" disabled={newer === undefined} onClick={() => newer && go(newer)}>
          Newer
        </Button>
        <Button ghost usage="town.expand" onClick={() => onOpen('cards')}>
          All postcards
        </Button>
        <Button usage="town.expand" disabled={older === undefined} onClick={() => older && go(older)}>
          Older
        </Button>
      </div>
      <p className="ts-dim ts-middle">Press the card to turn it over.</p>
    </Sheet>
  );
}
