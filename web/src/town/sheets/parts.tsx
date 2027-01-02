import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react';
import { Kit } from '../../components/kit.js';
import { Modal } from '../../components/Modal.js';
import { Notice } from '../../components/notice.js';
import type { TownView } from '../../types.js';
import { plural } from '../../view/plural.js';
import type { Standing } from '../art/types.js';
import { Drawn } from '../Drawn.js';
import type { TownOpen } from '../open.js';
import type { TownActions } from '../useTown.js';

// → docs/spec/robot-town.md#the-sheets

export interface SheetProps {
  town: TownView;
  actions: TownActions;
  onOpen: (open: TownOpen | null) => void;
}

export const shortDay = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** A dialog over the town: its title, what stands beside it, and anything the server refused. */
export function Sheet({
  title,
  label,
  beside,
  size,
  refusal,
  onClose,
  children,
}: {
  title: string;
  label?: string;
  beside?: ReactNode;
  size?: 'narrow' | 'wide';
  refusal?: string | null;
  onClose: () => void;
  children: ReactNode;
}): JSX.Element {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => body.current?.focus({ preventScroll: true }), []);
  return (
    <Modal
      face="modal"
      className={`ts-sheet ${size === undefined ? '' : `ts-${size}`}`}
      label={label ?? title}
      title={title}
      chips={beside}
      closeUsage="town.close"
      onClose={onClose}
    >
      <Kit>
        <div ref={body} className="ts-body" tabIndex={-1}>
          {children}
          {refusal != null && <Notice tone="red">{refusal}</Notice>}
        </div>
      </Kit>
    </Modal>
  );
}

/** Art on its own ground line. `frame` draws several at one scale, so the bigger one looks bigger. */
export function Picture({
  of,
  label,
  frame = of,
  className,
}: {
  of: Standing;
  label?: string;
  frame?: { width: number; height: number };
  className?: string;
}): JSX.Element {
  const width = Math.max(frame.width, of.width) + 12;
  const height = Math.max(frame.height, of.height) + 22;
  const named = label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label };
  return (
    <svg className={className} viewBox={`${-width / 2} ${14 - height} ${width} ${height}`} {...named}>
      <Drawn art={of.art} />
    </svg>
  );
}

export function Cogs({ n }: { n: number }): JSX.Element {
  return (
    <span className="ts-cogs">
      <svg viewBox="-12 -12 24 24" aria-hidden="true">
        <circle r="8.5" className="ts-teeth" />
        <circle r="7.5" />
        <circle r="3" className="ts-hole" />
      </svg>
      {plural(n, 'cog')}
    </span>
  );
}

/** What there is to spend, beside a shop's title. */
export function Purse({ cogs, freeGoes }: { cogs: number; freeGoes?: number }): JSX.Element {
  return (
    <span className="ts-purse">
      <Cogs n={cogs} />
      {freeGoes !== undefined && freeGoes > 0 && <span>{plural(freeGoes, 'free go', 'free goes')}</span>}
    </span>
  );
}

export const moreCogs = (need: number, have: number): string => `${plural(need - have, 'more cog')} needed`;

type Answer = { ok: true } | { ok: false; error: string };

/** One act at a time. `run` gives null where it was refused or another is still going, and says why in `refusal`. */
export function useAct(): {
  busy: boolean;
  refusal: string | null;
  run: <T extends Answer>(act: () => Promise<T>) => Promise<Extract<T, { ok: true }> | null>;
} {
  const going = useRef(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const run = async <T extends Answer>(act: () => Promise<T>): Promise<Extract<T, { ok: true }> | null> => {
    if (going.current) return null;
    going.current = true;
    setBusy(true);
    setRefusal(null);
    try {
      const answer = await act();
      if (answer.ok) return answer as Extract<T, { ok: true }>;
      setRefusal(answer.error);
      return null;
    } finally {
      going.current = false;
      setBusy(false);
    }
  };
  return { busy, refusal, run };
}
