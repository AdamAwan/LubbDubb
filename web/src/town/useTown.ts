import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { townApi } from '../apiTown.js';
import { usePolled } from '../hooks.js';
import type { OutfitId, RoofId, ThemeId, ThingKind, TownGlance, TownView, ToyId } from '../types.js';

// → docs/spec/robot-town.md#the-page

type TownDone = { ok: true } | { ok: false; error: string };

/** Each one saves, then reads the town again. None of them throws: a refusal comes back in its own words. */
export interface TownActions {
  pick(goal: number, thing: ThingKind): Promise<TownDone>;
  rename(robot: number, name: string): Promise<TownDone>;
  dress(robot: number, outfit: OutfitId): Promise<TownDone>;
  buy(kind: 'outfit' | 'theme', item: OutfitId | ThemeId): Promise<TownDone>;
  /** One go on the toy machine. `toy` is what came out, or null where the last set ran out and paid cogs. */
  toy(): Promise<{ ok: true; toy: ToyId | null } | { ok: false; error: string }>;
  theme(island: string, theme: ThemeId): Promise<TownDone>;
  roof(feature: number, roof: RoofId): Promise<TownDone>;
}

const REFRESH_MS = 60_000;

interface TownReading {
  town: TownView | null;
  failed: boolean;
  reload: () => void;
  actions: TownActions;
}

const refusal = (err: unknown): string =>
  err instanceof Error && err.message !== '' ? err.message : 'That was refused, and nothing said why.';

/** The town, read on opening, each minute, and again when what the cockpit already knows of it changes. */
export function useTown(glance: TownGlance): TownReading {
  const { reading, failed, reload } = usePolled(townApi.read, REFRESH_MS);
  const known = JSON.stringify(glance);
  const seen = useRef(known);
  useEffect(() => {
    if (seen.current === known) return;
    seen.current = known;
    reload();
  }, [known, reload]);

  const actions = useMemo((): TownActions => {
    const after = async <T>(work: Promise<T>): Promise<{ ok: true; got: T } | { ok: false; error: string }> => {
      try {
        const got = await work;
        reload();
        return { ok: true, got };
      } catch (err) {
        return { ok: false, error: refusal(err) };
      }
    };
    return {
      pick: (goal, thing) => after(townApi.pick(goal, thing)),
      rename: (robot, name) => after(townApi.robot(robot, { name })),
      dress: (robot, outfit) => after(townApi.robot(robot, { outfit })),
      buy: (kind, item) => after(townApi.buy(kind, item)),
      toy: async () => {
        const done = await after(townApi.toy());
        return done.ok ? { ok: true, toy: done.got.toy } : done;
      },
      theme: (island, theme) => after(townApi.theme(island, theme)),
      roof: (feature, roof) => after(townApi.roof(feature, roof)),
    };
  }, [reload]);

  return { town: reading, failed, reload, actions };
}

interface Size {
  width: number;
  height: number;
}

/** How big it is on the screen, and whether any of it is in view. `at` stands in until it has been measured. */
export function useStage(of: RefObject<HTMLElement | null>, at: Size): Size & { measured: boolean; inView: boolean } {
  const [size, setSize] = useState<Size & { measured: boolean }>({ ...at, measured: false });
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const el = of.current;
    if (el === null) return;
    const sizes = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight, measured: true }));
    const views = new IntersectionObserver((entries) => setInView(entries.at(-1)?.isIntersecting ?? true));
    sizes.observe(el);
    views.observe(el);
    return () => {
      sizes.disconnect();
      views.disconnect();
    };
  }, [of]);
  return { ...size, inView };
}

const REDUCED = '(prefers-reduced-motion: reduce)';

/** Whether whoever is looking has asked for stillness, and whether the tab is one being looked at. */
export function useStillness(): { reduced: boolean; hidden: boolean } {
  const [now, setNow] = useState({ reduced: true, hidden: false });
  useEffect(() => {
    const reduced = window.matchMedia(REDUCED);
    const read = (): void => setNow({ reduced: reduced.matches, hidden: document.hidden });
    read();
    reduced.addEventListener('change', read);
    document.addEventListener('visibilitychange', read);
    return () => {
      reduced.removeEventListener('change', read);
      document.removeEventListener('visibilitychange', read);
    };
  }, []);
  return now;
}
